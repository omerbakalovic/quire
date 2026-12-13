import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, AppState, BackHandler, PixelRatio, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import { setReaderDebug } from "@/debug/matrix-command";
import { classifyEncryption } from "@/domain/drm";
import { findBook, type Flow, type PositionReport } from "@/domain/library";
import { cleanPosition } from "@/domain/position";
import { markPlace, markPosition, sameMarkPlace, type ReadingMark } from "@/domain/reading-mark";
import { adjacentChapter, currentEntry, type NavEntry } from "@/domain/navigation";
import { EMPTY_SPEED, recordTurn, speedOf, timeLeft, type Speed, type SpeedState } from "@/domain/reading-speed";
import { t } from "@/i18n";
import { flushLibrary, getLibrary, loadLibrary, saveFlow, saveOpened, savePosition, saveReadingMark, saveSubjects, useLibrary } from "@/library/store";
import { appendNote, bookUrl, ensureLoopback, isServing, readerUrl, registerBook } from "@/renderer/book-url";
import { decideOpen } from "@/renderer/open-decision";
import { parseReaderMessage, type HostAction } from "@/renderer/protocol";
import { allowReaderNavigation, READER_ORIGIN_WHITELIST } from "@/renderer/webview-allow";
import { AmbientBands } from "@/reader/AmbientBands";
import { BackPill } from "@/reader/BackPill";
import { BookmarkRegion } from "@/reader/BookmarkRegion";
import { confirmExternalLink } from "@/reader/external-link";
import { ControlBars } from "@/reader/ControlBars";
import { LightVeil } from "@/reader/LightVeil";
import { openMessage } from "@/reader/open-message";
import { useBrightness } from "@/reader/useBrightness";
import { TurnOverlay, type TurnOverlayHandle } from "@/reader/TurnOverlay";
import { useReduceMotion } from "@/reader/useReduceMotion";
import { chromeFor, ChromeProvider } from "@/reader/chrome";
import { TocPanel } from "@/reader/TocPanel";
import { resolvedFor } from "@/settings/customization";
import { gestureMap } from "@/settings/gestures";
import { confirm } from "@/ui/confirm";
import { useLook } from "@/reader/useLook";

type ReaderWebView = WebView<object>;
type Phase = "starting" | "opening" | "reading" | "missing" | "drm" | "failed";

const PING_ID = "reader-ping";

/** One JSON line per reader event in files/quire-report.jsonl, for the phone matrix. */
function note(payload: Record<string, unknown>) {
  try {
    appendNote(JSON.stringify({ source: "reader", at: Date.now(), ...payload }));
  } catch {
    // The report file is a debugging aid. Reading never depends on it.
  }
}
const SAVE_EVERY_MS = 1500;

export default function BookScreen() {
  const strings = t().book;
  // `at`: "bookmark" or "last" from the library sheet; otherwise the bookmark.openAt setting decides (C7).
  const { id, at: openParam } = useLocalSearchParams<{ id: string; at?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const library = useLibrary();
  const book = id ? findBook(library, id) : null;
  const webRef = useRef<ReaderWebView>(null);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [mount, setMount] = useState(0);
  const [phase, setPhase] = useState<Phase>("starting");
  const [controls, setControls] = useState(true);
  const [flow, setFlowState] = useState<Flow>(() => getLibrary().flow);
  const flowRef = useRef(flow);
  flowRef.current = flow;
  // This session's reading speed, for "time left" in the header and footer.
  const speedState = useRef<SpeedState>(EMPTY_SPEED);
  const [speed, setSpeed] = useState<Speed>(() => speedOf(EMPTY_SPEED));
  const [chapter, setChapter] = useState<string | null>(null);
  const [fraction, setFraction] = useState<number | null>(book?.fraction ?? null);
  // Where the visible page starts; `fraction` is where it ends. Chapter logic needs the start.
  const [startFraction, setStartFraction] = useState<number | null>(null);
  // Page in the chapter and the chapter's page count, for the header and footer. Null in scroll mode.
  const [pageInChapter, setPageInChapter] = useState<{ page: number | null; pages: number | null }>({ page: null, pages: null });
  const [scrubbing, setScrubbing] = useState(false);
  // Height of the bottom control bars (layout slots), so the Back pill and notices sit above them.
  const [bottomHeight, setBottomHeight] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [toc, setToc] = useState<NavEntry[]>([]);
  const [tocHref, setTocHref] = useState<string | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  /** True while Reading Look (or any screen) is on top of the reader; the book stays open underneath. */
  const lookOpenRef = useRef(false);
  const [backStack, setBackStack] = useState<{ depth: number; label: string | null }>({ depth: 0, label: null });
  // Open at the reading bookmark: the book opens where it was left, then jumps there, so the Back pill returns to the last-read page.
  const [openAtMark] = useState(() => {
    if (!id || openParam === "last") return false;
    const mark = findBook(getLibrary(), id)?.readingMark ?? null;
    return mark !== null && (openParam === "bookmark" || resolvedFor(getLibrary().custom, id)["bookmark.openAt"] === "bookmark");
  });
  const markPending = useRef(openAtMark);
  // Keeps the opening cover up until that jump lands, so the last-read page doesn't flash first.
  const [holding, setHolding] = useState(openAtMark);
  // The visible page's chapter and first words, for a bookmark set here.
  const pageText = useRef<{ chapter: string | null; excerpt: string | null }>({ chapter: null, excerpt: null });
  const [toast, setToast] = useState<{ text: string; undo: (() => void) | null } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const answered = useRef(false);
  const lastSaved = useRef(0);
  const pending = useRef<PositionReport | null>(null);
  const latest = useRef<PositionReport | null>(
    book?.cfi
      ? { cfi: book.cfi, fraction: book.fraction, sectionIndex: book.sectionIndex, sectionFraction: book.sectionFraction }
      : null,
  );
  const tocOpenRef = useRef(false);
  const backDepth = useRef(0);
  const noteOpen = useRef(false);
  // The same, for drawing: the bookmark strip steps aside while a note is open, so the note's own buttons work.
  const [noteShown, setNoteShown] = useState(false);
  // The note's Back to text chip sits where the Back pill does; the pill waits until the chip is gone (emulator run 47).
  const [noteChip, setNoteChip] = useState(false);
  const canGoBack = useRef(false);
  const [fixedLayout, setFixedLayout] = useState(false);
  const tapZones = library.settings.tapZones;
  const screenRef = useRef<ComponentRef<typeof View>>(null);
  // Page-turn styles (docs/customization.md, 5.3): the picture of the page and the overlay that animates it.
  const pageRef = useRef<ComponentRef<typeof View>>(null);
  const overlayRef = useRef<TurnOverlayHandle>(null);
  const captureTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pageSize, setPageSize] = useState({ width: 0, height: 0 });
  const reduceMotion = useReduceMotion();
  const debugWaiters = useRef(new Map<string, (result: unknown) => void>());
  const debugSeq = useRef(0);

  const post = useCallback((message: object) => {
    webRef.current?.postMessage(JSON.stringify(message));
  }, []);
  const reader = useLook(library, id ?? null, phase === "reading", post);
  useBrightness(reader.settings["light.brightness"], phase === "reading");
  const turnStyle =
    fixedLayout || flow !== "paginated" || (reduceMotion && reader.settings["turn.followReduceMotion"]) ? "none" : reader.settings["turn.style"];
  // A string, so the effect that sends it runs only when a gesture really changes.
  const gestures = JSON.stringify(gestureMap(reader.settings));

  const flush = useCallback(() => {
    const next = pending.current;
    if (!next || !id) return;
    pending.current = null;
    lastSaved.current = Date.now();
    void savePosition(id, next);
  }, [id]);

  // Start (or reuse) the loopback server, register this book, and load the reader page.
  const connect = useCallback(async () => {
    if (!id) return;
    await loadLibrary();
    if (!findBook(getLibrary(), id)) {
      setPhase("missing");
      return;
    }
    await ensureLoopback();
    if (!registerBook(id)) {
      setPhase("missing");
      return;
    }
    answered.current = false;
    setPageUrl(readerUrl());
    setMount((value) => value + 1);
    setPhase("opening");
  }, [id]);

  useEffect(() => {
    void connect().catch(() => setPhase("failed"));
    if (id) void saveOpened(id);
  }, [connect, id]);

  // Until the page answers, keep pinging. Then open the book where it was left.
  useEffect(() => {
    if (!pageUrl) return;
    const timer = setInterval(() => {
      if (!answered.current) post({ type: "ping", id: PING_ID });
    }, 300);
    return () => clearInterval(timer);
  }, [pageUrl, mount, post]);

  // The process can outlive the server, and the WebView can lose its renderer.
  // Coming back to the foreground checks the server and reconnects if it is gone.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background" || state === "inactive") {
        flush();
        void flushLibrary();
        return;
      }
      if (state === "active") note({ phase: "foreground", id, serving: isServing() });
      if (state === "active" && !isServing()) {
        setNotice(strings.reloading);
        void connect().catch(() => setPhase("failed"));
      }
    });
    return () => {
      subscription.remove();
      flush();
    };
  }, [connect, flush, strings.reloading]);

  function onMessage(event: WebViewMessageEvent) {
    const message = parseReaderMessage(event.nativeEvent.data);
    if (!message || !id) return;
    switch (message.type) {
      case "pong": {
        if (message.id !== PING_ID || answered.current) return;
        answered.current = true;
        const saved = findBook(getLibrary(), id);
        const position =
          latest.current ??
          (saved ? { cfi: saved.cfi, fraction: saved.fraction, sectionIndex: saved.sectionIndex, sectionFraction: saved.sectionFraction } : null);
        // The page starts a new back stack with every open.
        backDepth.current = 0;
        setBackStack({ depth: 0, label: null });
        reader.opened();
        post(
          openMessage({
            id,
            url: bookUrl(id),
            flow: getLibrary().flow,
            position,
            look: reader.look,
            settings: getLibrary().settings,
            insets: { top: insets.top, bottom: insets.bottom, left: insets.left, right: insets.right },
          }),
        );
        return;
      }
      case "encryption": {
        const kind = classifyEncryption(message.xml);
        post({ type: "decision", id: message.id, kind, open: decideOpen(kind) });
        return;
      }
      case "opened":
        note({
          phase: "opened",
          id,
          title: message.title,
          sections: message.sections,
          openMs: message.openMs,
          rangeRequests: message.rangeRequests,
          restored: message.restored,
          restoredFrom: message.restoredFrom,
          flow: getLibrary().flow,
        });
        setToc(message.toc);
        setFixedLayout(message.fixedLayout);
        void saveSubjects(id, message.subjects);
        // Every open starts an empty jump stack in the page. Match it here too, so a pill
        // from an earlier visit can never outlive the open (phone run 7b, noteref).
        backDepth.current = 0;
        setBackStack({ depth: 0, label: null });
        setPhase("reading");
        setNotice(null);
        if (markPending.current) {
          markPending.current = false;
          if (!goToMark()) setHolding(false);
        }
        return;
      case "relocate": {
        note({
          phase: "relocate",
          id,
          cfi: message.cfi,
          fraction: message.fraction,
          section: message.sectionIndex,
          sectionFraction: message.sectionFraction,
          sinceTapMs: message.sinceTapMs,
        });
        const report: PositionReport = {
          cfi: message.cfi,
          fraction: message.fraction,
          sectionIndex: message.sectionIndex,
          sectionFraction: message.sectionFraction,
        };
        latest.current = report;
        pageText.current = { chapter: message.tocLabel, excerpt: message.excerpt };
        canGoBack.current = message.canGoBack;
        setFraction(message.fraction);
        setStartFraction(message.startFraction);
        setChapter(message.tocLabel);
        setTocHref(message.tocHref);
        setPageInChapter((was) => (was.page === message.page && was.pages === message.pages ? was : { page: message.page, pages: message.pages }));
        scheduleCapture();
        // Scroll mode has no pages, so it gives no samples; the last speed stays.
        speedState.current = recordTurn(speedState.current, {
          at: Date.now(),
          section: message.sectionIndex,
          page: flowRef.current === "paginated" ? message.page : null,
          fraction: message.fraction,
        });
        setSpeed((was) => {
          const next = speedOf(speedState.current);
          return was.secondsPerPage === next.secondsPerPage && was.secondsPerBook === next.secondsPerBook ? was : next;
        });
        pending.current = report;
        if (Date.now() - lastSaved.current > SAVE_EVERY_MS) flush();
        if (holding && !markPending.current) setHolding(false);
        return;
      }
      case "action":
        runAction(message.action);
        return;
      case "turning":
        void startTurn(message.direction);
        return;
      case "back-stack":
        if (message.id !== id) return;
        note({ phase: "back-stack", id, depth: message.depth });
        backDepth.current = message.depth;
        setBackStack({ depth: message.depth, label: message.label });
        return;
      case "note":
        noteOpen.current = message.open;
        setNoteShown(message.open);
        note({ phase: "note", id, open: message.open, href: message.href, error: message.error });
        if (message.open) setControls(false);
        return;
      case "note-chip":
        setNoteChip(message.shown);
        return;
      case "refused":
        note({ phase: "refused", id, kind: message.kind });
        setPhase("drm");
        return;
      case "failed":
        note({ phase: "failed", id, error: message.error });
        setPhase("failed");
        return;
      case "external-link":
        note({ phase: "external-link", id, href: message.href });
        confirmExternalLink(message.href, setNotice, { chrome: chromeFor(reader.theme) });
        return;
      case "debug": {
        const waiter = debugWaiters.current.get(message.reqId);
        debugWaiters.current.delete(message.reqId);
        waiter?.(message.result);
        return;
      }
      default:
        return;
    }
  }

  // Settings changed elsewhere reach the open page.
  useEffect(() => {
    if (id && phase === "reading") post({ type: "settings", id, tapZones, gestures: JSON.parse(gestures), turns: turnStyle !== "none" });
  }, [id, phase, tapZones, gestures, turnStyle, post]);

  // The system bars can change, for example on rotation. The page keeps its sheet and text clear of them.
  useEffect(() => {
    if (id && phase === "reading") post({ type: "insets", id, top: insets.top, bottom: insets.bottom, left: insets.left, right: insets.right });
  }, [id, phase, insets.top, insets.bottom, insets.left, insets.right, post]);

  // Android back closes an open note, then the contents, then steps back through jumps,
  // then returns from a note's "Go to note", then leaves the book.
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      // Another screen is on top (Reading Look): its back closes it, not the book's history.
      if (!id || lookOpenRef.current) return false;
      if (noteOpen.current) {
        post({ type: "close-note", id });
        noteOpen.current = false;
        return true;
      }
      if (tocOpenRef.current) {
        tocOpenRef.current = false;
        setTocOpen(false);
        return true;
      }
      if (backDepth.current > 0) {
        post({ type: "back", id });
        return true;
      }
      if (canGoBack.current) {
        post({ type: "history-back", id });
        canGoBack.current = false;
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [id, post]);

  // Reading Look (or any screen) on top: keep the place saved in case the system recycles
  // the WebView, and take no turn pictures of a page nobody sees.
  useFocusEffect(
    useCallback(() => {
      lookOpenRef.current = false;
      return () => {
        lookOpenRef.current = true;
        flush();
        void flushLibrary();
      };
    }, [flush]),
  );

  // The opening cover never outstays a jump that doesn't land (a bookmark that no longer resolves).
  useEffect(() => {
    if (!holding || phase !== "reading") return;
    const timer = setTimeout(() => setHolding(false), 2000);
    return () => clearTimeout(timer);
  }, [holding, phase]);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // Save the position every so often while reading, not on every relocate.
  useEffect(() => {
    const timer = setInterval(flush, SAVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [flush]);

  function switchFlow(next: Flow) {
    if (next === flow || !id) return;
    note({ phase: "flow", id, flow: next, cfi: latest.current?.cfi ?? null });
    setFlowState(next);
    void saveFlow(next);
    post({ type: "flow", id, flow: next });
  }

  const at = startFraction ?? fraction;
  const current = currentEntry(toc, tocHref, at);

  /** Aa: Reading Look on top of the book (roadmap C1). The reader stays mounted, so the place is kept. */
  function showLook() {
    if (!id) return;
    router.push({ pathname: "/look", params: { book: id } });
  }

  function showToc(open: boolean) {
    tocOpenRef.current = open;
    setTocOpen(open);
  }

  function jumpTo(target: { href: string } | { fraction: number }) {
    if (!id) return;
    note({ phase: "jump", id, target, from: latest.current?.cfi ?? null });
    post({ type: "goto", id, target });
  }

  /**
   * Take a picture of the page once it has settled after a move, so the next
   * turn can animate. Nothing is captured while something covers the page.
   */
  function scheduleCapture() {
    overlayRef.current?.invalidate();
    if (captureTimer.current) clearTimeout(captureTimer.current);
    captureTimer.current = setTimeout(() => {
      captureTimer.current = null;
      if (noteOpen.current || tocOpenRef.current || lookOpenRef.current) return;
      void overlayRef.current?.capture().then((ms) => {
        if (ms !== null) note({ phase: "turn-capture", id, ms });
      });
    }, CAPTURE_AFTER_MS);
  }

  /**
   * The page asks to turn: put the picture up first, then let it turn
   * underneath. A turn during an animation ends it. Without a picture yet (a
   * quick second turn, or the first after a note, Contents or Reading look
   * closed), one is taken now rather than turning without the animation
   * (Omer, 2026-12-02: turns often didn't animate).
   */
  async function startTurn(direction: 1 | -1) {
    const overlay = overlayRef.current;
    const asked = performance.now();
    if (overlay?.busy()) overlay.finish();
    // The page is about to move; its relocate asks for the next picture.
    if (captureTimer.current) clearTimeout(captureTimer.current);
    captureTimer.current = null;
    if (overlay && !overlay.ready()) {
      const ms = await overlay.capture();
      note({ phase: "turn-capture", id, ms, onDemand: true });
    }
    const shown = overlay ? await overlay.show(direction) : false;
    post({ type: "turn-go", id });
    if (shown) {
      overlay?.play();
      note({ phase: "turn-start", id, style: turnStyle, firstFrameMs: Math.round(performance.now() - asked) });
    }
  }

  /** A gesture's action (docs/customization.md, 3.5): the same thing the matching control does. */
  function runAction(action: HostAction) {
    note({ phase: "gesture", id, action });
    switch (action) {
      case "bars":
        setControls((value) => !value);
        return;
      case "contents":
        showToc(true);
        return;
      case "look":
        if (!fixedLayout) showLook();
        return;
      case "prevChapter":
      case "nextChapter":
        stepChapter(action === "prevChapter" ? "prev" : "next");
        return;
      case "flow":
        if (!fixedLayout) switchFlow(flow === "paginated" ? "scrolled" : "paginated");
        return;
      case "back":
        router.back();
        return;
      case "bookmarkSet":
        setMarkHere();
        return;
      case "bookmarkGo":
        goToMark();
        return;
      case "bookmarkRemove":
        removeMark();
        return;
    }
  }

  /** A short message over the page, with Undo for 5 s when there is something to undo. */
  function showToast(text: string, undo: (() => void) | null = null) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), undo ? 5000 : 2500);
  }

  /** The bookmark as stored now, not as of the last render (a dialog's button can run later). */
  function currentMark(): ReadingMark | null {
    return id ? (findBook(getLibrary(), id)?.readingMark ?? null) : null;
  }

  const placeOfMark = (mark: ReadingMark) => markPlace(mark, strings.markPercent);

  /**
   * Set bookmark (C7): puts it on the visible page. Moving one that is
   * elsewhere asks first, unless the reader turned that off; then Undo.
   * This and Remove are the only writes to the bookmark.
   */
  function setMarkHere() {
    const here = latest.current;
    if (!id || !here) return;
    const was = currentMark();
    if (sameMarkPlace(was, here.cfi)) {
      showToast(strings.markAlready);
      return;
    }
    const next: ReadingMark = { ...cleanPosition(here), chapter: pageText.current.chapter, excerpt: pageText.current.excerpt, setAt: Date.now() };
    const put = (text: string) => {
      note({ phase: "bookmark-set", id, cfi: next.cfi, moved: was !== null });
      void saveReadingMark(id, next);
      showToast(text, () => void saveReadingMark(id, was));
    };
    if (!was) {
      put(strings.markSetDone);
      return;
    }
    if (!reader.settings["bookmark.confirmMove"]) {
      put(strings.markMoved);
      return;
    }
    confirm({
      title: strings.markMoveTitle,
      body: strings.markMoveBody(placeOfMark(was)),
      chrome,
      buttons: [
        { text: strings.cancel, style: "cancel" },
        { text: strings.markMove, onPress: () => put(strings.markMoved) },
      ],
    });
  }

  /** Go to bookmark: a jump, so it never moves the bookmark and the Back pill returns. False when there is none. */
  function goToMark(): boolean {
    const mark = currentMark();
    if (!id || !mark) {
      showToast(strings.markNone);
      return false;
    }
    note({ phase: "bookmark-go", id, cfi: mark.cfi, from: latest.current?.cfi ?? null });
    post({ type: "goto", id, target: { mark: markPosition(mark) } });
    return true;
  }

  function removeMark() {
    const mark = currentMark();
    if (!id || !mark) {
      showToast(strings.markNone);
      return;
    }
    note({ phase: "bookmark-remove", id });
    void saveReadingMark(id, null);
    showToast(strings.markRemoved, () => void saveReadingMark(id, mark));
  }

  /** A long press on Set: where the bookmark is, and Remove. */
  function markMenu() {
    const mark = currentMark();
    if (!mark) {
      showToast(strings.markNone);
      return;
    }
    confirm({
      title: strings.markMenuTitle,
      body: strings.markMenuBody(placeOfMark(mark), mark.excerpt),
      chrome,
      buttons: [
        { text: strings.cancel, style: "cancel" },
        { text: strings.markRemove, style: "destructive", onPress: removeMark },
      ],
    });
  }

  function stepChapter(dir: "prev" | "next") {
    const index = adjacentChapter(toc, current, dir, at);
    const href = index >= 0 ? toc[index].href : null;
    if (href) jumpTo({ href });
  }

  // Debug builds: the phone matrix (scripts/phone-matrix.mjs) drives and measures this screen.
  async function handleDebug(action: string, args: Record<string, unknown>): Promise<unknown> {
    const screen = await new Promise<{ x: number; y: number; width: number; height: number } | null>((resolve) => {
      const node = screenRef.current;
      if (!node) {
        resolve(null);
        return;
      }
      node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
    });
    const native = { screen, scale: PixelRatio.get(), controls, phase, flow, noteOpen: noteOpen.current };
    switch (action) {
      case "layout":
        return { native };
      case "flow": {
        const next: Flow = args.flow === "scrolled" ? "scrolled" : "paginated";
        switchFlow(next);
        return { native: { ...native, flow: next } };
      }
      case "turn":
        post({ type: "turn", id, dir: args.dir === "prev" ? "prev" : "next" });
        return { native };
      case "controls":
        setControls(args.show === true);
        return { native: { ...native, controls: args.show === true } };
      default: {
        const reqId = `debug-${++debugSeq.current}`;
        const page = await new Promise<unknown>((resolve) => {
          debugWaiters.current.set(reqId, resolve);
          post({ ...args, type: "debug", id, reqId, action });
        });
        return { native, page };
      }
    }
  }
  const debugRef = useRef(handleDebug);
  useEffect(() => {
    debugRef.current = handleDebug;
  });
  useEffect(() => {
    if (!__DEV__ || !id || phase !== "reading") return;
    return setReaderDebug(id, (action, args) => debugRef.current(action, args));
  }, [id, phase]);

  const message =
    phase === "missing" ? strings.notFound : phase === "drm" ? strings.drm : phase === "failed" ? strings.failed : null;

  const chrome = chromeFor(reader.chrome);
  return (
    <ChromeProvider chrome={chrome}>
      <View ref={screenRef} style={[styles.screen, { backgroundColor: reader.look.page }]} collapsable={false}>
        <StatusBar style={chrome.statusBar} />
        <Stack.Screen options={{ headerShown: false }} />
        <View
          ref={pageRef}
          style={styles.page}
          collapsable={false}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setPageSize((was) => (was.width === width && was.height === height ? was : { width, height }));
          }}
        >
        {pageUrl && !message ? (
          <WebView<object>
            key={mount}
            ref={webRef}
            style={[styles.web, { backgroundColor: reader.look.page }]}
            originWhitelist={READER_ORIGIN_WHITELIST}
            source={{ uri: pageUrl }}
            onLoadEnd={() => post({ type: "ping", id: PING_ID })}
            onMessage={onMessage}
            onShouldStartLoadWithRequest={(request) => allowReaderNavigation(request.url)}
            onRenderProcessGone={() => {
              note({ phase: "render-process-gone", id });
              setNotice(strings.reloading);
              void connect().catch(() => setPhase("failed"));
            }}
            setSupportMultipleWindows={false}
            javaScriptEnabled
          />
        ) : null}
        {/* The bands sit above the page, so they would show through the note sheet ("1 of 2" over Go to note): they step aside while a note is open. */}
        {phase === "reading" && !fixedLayout && !noteShown ? (
          <AmbientBands
            settings={reader.settings}
            theme={reader.theme}
            insets={insets}
            scrolled={flow === "scrolled"}
            info={{
              title: book?.title ?? null,
              author: book?.authors?.[0] ?? null,
              chapter,
              page: pageInChapter.page,
              pages: pageInChapter.pages,
              fraction,
              ...secondsLeft(timeLeft(speed, { page: pageInChapter.page, pages: pageInChapter.pages, fraction })),
            }}
            mark={book?.readingMark ? { chapter: book.readingMark.chapter } : null}
            onMarkGo={() => void goToMark()}
            onMarkHint={() => showToast(strings.markDoubleTap)}
          />
        ) : null}
        {phase === "reading" && reader.settings["bookmark.enabled"] && !noteShown ? (
          // The dedicated Go strip (C7b): above the page, so taps in it never turn a page.
          <BookmarkRegion
            region={reader.settings["bookmark.goRegion"]}
            size={reader.settings["bookmark.goRegionSize"]}
            activation={reader.settings["bookmark.goActivation.region"]}
            width={pageSize.width}
            height={pageSize.height}
            insets={insets}
            marked={Boolean(book?.readingMark)}
            ink={reader.theme.inkMuted}
            onGo={() => void goToMark()}
            onHint={() => showToast(strings.markDoubleTap)}
          />
        ) : null}
        </View>
        {phase === "reading" && turnStyle !== "none" ? (
          <TurnOverlay
            ref={overlayRef}
            target={pageRef}
            style={turnStyle}
            durationMs={reader.settings["turn.duration"]}
            width={pageSize.width}
            height={pageSize.height}
            onFrameTimes={(report) => note({ phase: "turn-anim", id, ...report })}
            // A capture asked for during an animation was refused; take it once the overlay is gone.
            onIdle={scheduleCapture}
          />
        ) : null}
        {phase === "reading" ? <LightVeil dimmer={reader.settings["light.dimmer"]} warmth={reader.settings["light.warmth"]} /> : null}
      {phase === "starting" || phase === "opening" || holding ? (
          <View style={[styles.overlay, { backgroundColor: reader.look.page }]} pointerEvents="none">
            <ActivityIndicator size="large" color={reader.look.muted} />
            <Text style={[styles.overlayText, { color: reader.look.ink }]}>{strings.opening}</Text>
          </View>
        ) : null}
        {message ? (
          <View style={[styles.overlay, { backgroundColor: reader.look.page }]}>
            <Text style={[styles.overlayText, { color: reader.look.ink }]}>{message}</Text>
            <Pressable onPress={() => router.back()} accessibilityRole="button" style={[styles.button, { backgroundColor: chrome.controlOn }]}>
              <Text style={[styles.buttonText, { color: chrome.controlOnInk }]}>{strings.back}</Text>
            </Pressable>
          </View>
        ) : null}
        {controls && phase === "reading" ? (
          <ControlBars
            settings={reader.settings}
            insets={insets}
            title={book?.title ?? ""}
            chapter={chapter}
            fraction={fraction}
            toc={toc}
            flow={flow}
            fixedLayout={fixedLayout}
            onBack={() => router.back()}
            onFlow={switchFlow}
            onContents={() => showToc(true)}
            onChapter={stepChapter}
            onSeek={(value) => jumpTo({ fraction: value })}
            onScrub={setScrubbing}
            onLook={showLook}
            onBottomHeight={setBottomHeight}
            marked={Boolean(book?.readingMark)}
            onMarkSet={setMarkHere}
            onMarkGo={() => void goToMark()}
            onMarkMenu={markMenu}
            onMarkHint={() => showToast(strings.markDoubleTap)}
          />
        ) : null}
        {phase === "reading" && !tocOpen && !scrubbing && !noteShown && !noteChip ? (
          <BackPill
            depth={backStack.depth}
            label={backStack.label}
            bottom={controls ? Math.max(bottomHeight, insets.bottom) + 8 : insets.bottom + 24}
            onBack={() => post({ type: "back", id })}
            onDismiss={() => post({ type: "back", id, clear: true })}
          />
        ) : null}
        {tocOpen ? (
          <TocPanel
            toc={toc}
            current={current}
            topInset={insets.top}
            bottomInset={insets.bottom}
            onClose={() => showToc(false)}
            onSelect={(entry) => {
              showToc(false);
              if (entry.href) jumpTo({ href: entry.href });
            }}
          />
        ) : null}
        {toast && !notice ? (
          <View style={[styles.notice, styles.toast, { backgroundColor: chrome.sheet, borderColor: chrome.line }, { bottom: controls ? Math.max(bottomHeight, insets.bottom) + 8 : insets.bottom + 72 }]} accessibilityLiveRegion="polite">
            <Text style={[styles.noticeText, styles.toastText, { color: chrome.sheetInk }]}>{toast.text}</Text>
            {toast.undo ? (
              <Pressable
                onPress={() => {
                  toast.undo?.();
                  setToast(null);
                }}
                accessibilityRole="button"
                hitSlop={8}
              >
                <Text style={[styles.noticeText, styles.undo, { color: chrome.accent }]}>{strings.undo}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {notice ? (
          <Pressable style={[styles.notice, { backgroundColor: chrome.sheet, borderColor: chrome.line }, { bottom: controls ? Math.max(bottomHeight, insets.bottom) + 8 : insets.bottom + 72 }]} onPress={() => setNotice(null)}>
            <Text style={[styles.noticeText, { color: chrome.sheetInk }]}>{notice}</Text>
          </Pressable>
        ) : null}
      </View>
    </ChromeProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  web: { flex: 1 },
  page: { flex: 1 },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 16,
  },
  overlayText: { fontSize: 16, textAlign: "center" },
  button: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8 },
  buttonText: { fontSize: 16 },
  notice: {
    position: "absolute",
    left: 16,
    right: 16,
    padding: 12,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeText: { fontSize: 14, textAlign: "center" },
  toast: { flexDirection: "row", alignItems: "center", gap: 12 },
  toastText: { flex: 1, textAlign: "left" },
  undo: { fontWeight: "600" },
});

function secondsLeft(left: { chapter: number | null; book: number | null }) {
  return { secondsLeftChapter: left.chapter, secondsLeftBook: left.book };
}

// Long enough for the page to settle after a turn, and for header and footer lines to update.
// The picture is also taken on demand when a turn finds none, so this only needs to be short enough to usually win.
const CAPTURE_AFTER_MS = 150;
