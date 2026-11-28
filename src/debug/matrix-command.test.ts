import assert from "node:assert/strict";
import { test } from "node:test";

import { parseMatrixCommand, readerDebug, setReaderDebug } from "./matrix-command.ts";

test("matrix commands parse only known shapes", () => {
  assert.deepEqual(parseMatrixCommand('{"seq":1,"cmd":"hello"}'), { seq: 1, cmd: "hello" });
  assert.deepEqual(parseMatrixCommand('{"seq":2,"cmd":"open","id":"abc_12"}'), { seq: 2, cmd: "open", id: "abc_12" });
  assert.equal(parseMatrixCommand('{"seq":2,"cmd":"open","id":"../x"}'), null);
  assert.equal(parseMatrixCommand('{"seq":-1,"cmd":"hello"}'), null);
  assert.equal(parseMatrixCommand('{"seq":1.5,"cmd":"hello"}'), null);
  assert.equal(parseMatrixCommand('{"seq":1,"cmd":"rm"}'), null);
  assert.equal(parseMatrixCommand("not json"), null);
  assert.equal(parseMatrixCommand('{"seq":3,"cmd":"settings","tapZones":"sideways"}'), null);
  assert.deepEqual(parseMatrixCommand('{"seq":4,"cmd":"reader","action":"find-notes","args":{"min":3}}'), {
    seq: 4,
    cmd: "reader",
    action: "find-notes",
    args: { min: 3 },
  });
  assert.equal(parseMatrixCommand('{"seq":5,"cmd":"reader","action":"Bad Action"}'), null);
  assert.deepEqual(parseMatrixCommand('{"seq":6,"cmd":"reader","action":"state","args":[1]}'), {
    seq: 6,
    cmd: "reader",
    action: "state",
    args: {},
  });
});

test("setting takes a known key with a valid value, or null to clear it", () => {
  assert.deepEqual(parseMatrixCommand('{"seq":9,"cmd":"setting","key":"type.fontSize","value":120,"book":"abc_12"}'), {
    seq: 9,
    cmd: "setting",
    key: "type.fontSize",
    value: 120,
    book: "abc_12",
  });
  assert.deepEqual(parseMatrixCommand('{"seq":10,"cmd":"setting","key":"type.fontSize","value":null}'), {
    seq: 10,
    cmd: "setting",
    key: "type.fontSize",
    value: null,
    book: null,
  });
  // Numbers are stepped and clamped the way the panel does it.
  assert.equal((parseMatrixCommand('{"seq":11,"cmd":"setting","key":"type.fontSize","value":999}') as { value: unknown }).value, 300);
  assert.equal(parseMatrixCommand('{"seq":12,"cmd":"setting","key":"type.nope","value":1}'), null);
  assert.equal(parseMatrixCommand('{"seq":13,"cmd":"setting","key":"type.fontSize","value":"big"}'), null);
  assert.equal(parseMatrixCommand('{"seq":14,"cmd":"setting","key":"type.fontSize","value":110,"book":"../x"}'), null);
  assert.equal(parseMatrixCommand('{"seq":15,"cmd":"setting","key":"type.fontSize"}'), null);
});

test("add-font takes only a file in the app's own command font folder", () => {
  const path = "/data/user/0/app.quire.reader.dev/files/quire-cmd-fonts/Bookerly-Regular.ttf";
  assert.deepEqual(parseMatrixCommand(JSON.stringify({ seq: 7, cmd: "add-font", path })), { seq: 7, cmd: "add-font", path });
  for (const bad of [
    "/sdcard/Download/x.ttf",
    "/data/user/0/app.quire.reader.dev/files/quire-cmd-fonts/../library.json",
    "/data/user/0/app.quire.reader.dev/files/quire-cmd-fonts/x.exe",
    "file:///data/user/0/app.quire.reader.dev/files/quire-cmd-fonts/x.ttf",
  ]) {
    assert.equal(parseMatrixCommand(JSON.stringify({ seq: 8, cmd: "add-font", path: bad })), null, bad);
  }
});

test("only the latest reader screen receives reader commands", async () => {
  const offA = setReaderDebug("a", async () => "a");
  const offB = setReaderDebug("b", async () => "b");
  offA();
  assert.equal(readerDebug()?.id, "b");
  offB();
  assert.equal(readerDebug(), null);
});

test("look opens Reading Look over the book or goes back", () => {
  assert.deepEqual(parseMatrixCommand('{"seq":3,"cmd":"look","open":true,"tab":"page"}'), { seq: 3, cmd: "look", open: true, tab: "page" });
  assert.deepEqual(parseMatrixCommand('{"seq":3,"cmd":"look","open":false}'), { seq: 3, cmd: "look", open: false, tab: null });
  assert.deepEqual(parseMatrixCommand('{"seq":3,"cmd":"look","open":true,"tab":"../x"}'), { seq: 3, cmd: "look", open: true, tab: null });
  assert.equal(parseMatrixCommand('{"seq":3,"cmd":"look","open":"yes"}'), null);
});
