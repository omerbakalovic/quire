import assert from "node:assert/strict";
import test from "node:test";

import { parseReaderMessage } from "./protocol.ts";

test("accepts a pong with an id", () => {
  assert.deepEqual(parseReaderMessage('{"type":"pong","id":"bridge-1"}'), {
    type: "pong",
    id: "bridge-1",
  });
});

test("rejects anything that is not a reader message", () => {
  assert.equal(parseReaderMessage('{"type":"ping","id":"x"}'), null);
  assert.equal(parseReaderMessage('{"type":"pong"}'), null);
  assert.equal(parseReaderMessage("not json"), null);
  assert.equal(parseReaderMessage('{"type":"result","id":"x","report":{}}'), null);
});

test("accepts an encryption excerpt and a check result", () => {
  assert.deepEqual(parseReaderMessage('{"type":"encryption","id":"drm","xml":null}'), {
    type: "encryption",
    id: "drm",
    xml: null,
  });
  assert.deepEqual(
    parseReaderMessage('{"type":"first","id":"font","report":{"engineOpened":true}}'),
    { type: "first", id: "font", report: { engineOpened: true } },
  );
  assert.deepEqual(
    parseReaderMessage('{"type":"result","id":"scripted","report":{"engineOpened":true,"scriptRan":false}}'),
    {
      type: "result",
      id: "scripted",
      report: { engineOpened: true, scriptRan: false },
    },
  );
});

test("accepts the reading messages and cleans their fields", () => {
  assert.deepEqual(
    parseReaderMessage(
      JSON.stringify({
        type: "relocate",
        id: "b1",
        cfi: "epubcfi(/6/4!/4/2)",
        fraction: 0.5,
        tocLabel: "Letter I",
        sectionIndex: "3",
        page: 3,
        pages: 12,
        sectionCount: 38,
      }),
    ),
    {
      type: "relocate",
      id: "b1",
      cfi: "epubcfi(/6/4!/4/2)",
      fraction: 0.5,
      tocLabel: "Letter I",
      tocHref: null,
      sectionIndex: null,
      sectionFraction: null,
      startFraction: null,
      page: 3,
      pages: 12,
      sectionCount: 38,
      sinceTapMs: null,
      canGoBack: false,
      excerpt: null,
    },
  );
  const marked = parseReaderMessage('{"type":"relocate","id":"b1","cfi":"epubcfi(/6/2)","excerpt":"Call me Ishmael."}');
  assert.equal(marked?.type === "relocate" && marked.excerpt, "Call me Ishmael.");
  const linked = parseReaderMessage('{"type":"relocate","id":"b1","cfi":"epubcfi(/6/2)","canGoBack":true}');
  assert.equal(linked?.type === "relocate" && linked.canGoBack, true);
  const debug = parseReaderMessage('{"type":"debug","id":"b1","reqId":"debug-1","result":{"ok":true}}');
  assert.deepEqual(debug, { type: "debug", id: "b1", reqId: "debug-1", result: { ok: true } });
  assert.equal(parseReaderMessage('{"type":"debug","id":"b1","result":1}'), null);
  assert.equal(parseReaderMessage('{"type":"relocate","id":"b1","cfi":""}'), null);
  assert.deepEqual(parseReaderMessage('{"type":"action","id":"b1","action":"bars"}'), { type: "action", id: "b1", action: "bars" });
  assert.deepEqual(parseReaderMessage('{"type":"action","id":"b1","action":"contents"}'), { type: "action", id: "b1", action: "contents" });
  assert.deepEqual(parseReaderMessage('{"type":"action","id":"b1","action":"bookmarkGo"}'), { type: "action", id: "b1", action: "bookmarkGo" });
  // The page turns pages itself, and unknown actions are dropped.
  assert.equal(parseReaderMessage('{"type":"action","id":"b1","action":"nextPage"}'), null);
  assert.equal(parseReaderMessage('{"type":"action","id":"b1","action":"rm"}'), null);
  assert.equal(parseReaderMessage('{"type":"tap","id":"b1","zone":"center"}'), null);
  const opened = parseReaderMessage(
    JSON.stringify({ type: "opened", id: "b1", title: 7, sections: 4, toc: [{ label: "One", depth: 99 }, null], subjects: ["Sea stories", 3, ""] }),
  );
  assert.deepEqual(opened, {
    type: "opened",
    id: "b1",
    title: null,
    sections: 4,
    toc: [{ label: "One", href: null, depth: 10, section: null, fraction: null }],
    openMs: null,
    rangeRequests: null,
    restored: false,
    restoredFrom: null,
    fixedLayout: false,
    subjects: ["Sea stories"],
  });
  assert.deepEqual(
    parseReaderMessage(
      JSON.stringify({ type: "relocate", id: "b1", cfi: "epubcfi(/6/4)", tocHref: "c1.xhtml", sectionIndex: 1, sectionFraction: 0.25 }),
    ),
    {
      type: "relocate",
      id: "b1",
      cfi: "epubcfi(/6/4)",
      fraction: null,
      tocLabel: null,
      tocHref: "c1.xhtml",
      sectionIndex: 1,
      sectionFraction: 0.25,
      startFraction: null,
      page: null,
      pages: null,
      sectionCount: null,
      sinceTapMs: null,
      canGoBack: false,
      excerpt: null,
    },
  );
  const restoredOpen = parseReaderMessage(JSON.stringify({ type: "opened", id: "b1", restored: true, restoredFrom: "section" }));
  assert.equal(restoredOpen?.type === "opened" && restoredOpen.restoredFrom, "section");
  const oddOpen = parseReaderMessage(JSON.stringify({ type: "opened", id: "b1", restoredFrom: "elsewhere" }));
  assert.equal(oddOpen?.type === "opened" && oddOpen.restoredFrom, null);
  assert.deepEqual(parseReaderMessage('{"type":"back-stack","id":"b1","depth":2.7,"label":"Two"}'), {
    type: "back-stack",
    id: "b1",
    depth: 2,
    label: "Two",
  });
  assert.deepEqual(parseReaderMessage('{"type":"back-stack","id":"b1","depth":-4}'), {
    type: "back-stack",
    id: "b1",
    depth: 0,
    label: null,
  });
  assert.deepEqual(parseReaderMessage('{"type":"failed","id":"b1"}'), {
    type: "failed",
    id: "b1",
    error: "unknown error",
  });
});

test("the note chip message says whether the chip shows", () => {
  assert.deepEqual(parseReaderMessage(JSON.stringify({ type: "note-chip", id: "b", shown: true })), { type: "note-chip", id: "b", shown: true });
  assert.deepEqual(parseReaderMessage(JSON.stringify({ type: "note-chip", id: "b", shown: "yes" })), { type: "note-chip", id: "b", shown: false });
});
