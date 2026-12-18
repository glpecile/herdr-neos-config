import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDiff, wordDiff, foldRows, changeStarts, LARGE_DIFF, WORD_DIFF_CELLS } from "../mods/grand-neos/diffmodel.js";

// Fixtures are real `git diff -U99999 --no-color --no-ext-diff` output.
const PAIRS = `diff --git a/f.txt b/f.txt
index f9d9a01..f1c25b9 100644
--- a/f.txt
+++ b/f.txt
@@ -1,7 +1,9 @@
 a
 b
 c
-d
-e
+R1
+R2
+R3
 f
 g
+h
`;

const DELETED = `diff --git a/del.txt b/del.txt
deleted file mode 100644
index b77b4eb..0000000
--- a/del.txt
+++ /dev/null
@@ -1,2 +0,0 @@
-x
-y
`;

const BINARY = `diff --git a/x.bin b/x.bin
index 7989678..f4949ed 100644
Binary files a/x.bin and b/x.bin differ
`;

const CRLF = "diff --git a/crlf.txt b/crlf.txt\nindex e1587ff..103b2f6 100644\n--- a/crlf.txt\n+++ b/crlf.txt\n@@ -1,3 +1,3 @@\n one\r\n-two\r\n+TWO\r\n three\r\n";

const NONL = `diff --git a/nonl.txt b/nonl.txt
index 1c1206e..f894019 100644
--- a/nonl.txt
+++ b/nonl.txt
@@ -1 +1 @@
-last
\\ No newline at end of file
+last2
\\ No newline at end of file
`;

const same = (n) => ({ kind: "same", old: { n, text: "s" + n }, new: { n, text: "s" + n } });
const chg = (n) => ({ kind: "changed", old: { n, text: "o" }, new: { n, text: "n" }, words: { old: [], new: [] } });
const sameRows = (count, from = 1) => Array.from({ length: count }, (_, i) => same(from + i));

test("pairs removed and added lines in order into changed rows", () => {
  const { binary, rows } = parseDiff(PAIRS);
  assert.equal(binary, false);
  assert.deepEqual(rows.map((r) => r.kind), ["same", "same", "same", "changed", "changed", "added", "same", "same", "added"]);
  assert.equal(rows[3].old.text, "d");
  assert.equal(rows[3].new.text, "R1");
  assert.equal(rows[4].old.text, "e");
  assert.equal(rows[4].new.text, "R2");
  assert.equal(rows[5].old, null);
  assert.equal(rows[5].new.text, "R3");
  assert.ok(rows[3].words && rows[4].words);
  assert.equal(rows[5].words, undefined);
  assert.equal(rows[0].words, undefined);
});

test("line numbers follow the hunk header", () => {
  const { rows } = parseDiff(PAIRS);
  assert.deepEqual(rows.map((r) => [r.old?.n ?? null, r.new?.n ?? null]),
    [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [null, 6], [6, 7], [7, 8], [null, 9]]);
});

test("deleted file has only old rows", () => {
  const { binary, rows } = parseDiff(DELETED);
  assert.equal(binary, false);
  assert.deepEqual(rows.map((r) => r.kind), ["removed", "removed"]);
  assert.ok(rows.every((r) => r.new === null));
  assert.deepEqual(rows.map((r) => [r.old.n, r.old.text]), [[1, "x"], [2, "y"]]);
});

test("binary", () => {
  assert.deepEqual(parseDiff(BINARY), { binary: true, rows: [] });
});

test("ignores no-newline marker and strips CR", () => {
  const { rows } = parseDiff(NONL);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "changed");
  assert.equal(rows[0].old.text, "last");
  assert.equal(rows[0].new.text, "last2");
  const crlf = parseDiff(CRLF).rows;
  assert.deepEqual(crlf.map((r) => r.kind), ["same", "changed", "same"]);
  assert.equal(crlf[0].old.text, "one");
  assert.equal(crlf[1].new.text, "TWO");
  assert.equal(crlf[2].new.text, "three");
});

test("wordDiff marks only the changed identifier", () => {
  const a = "var t = templates.get(c)";
  const b = "var t = engine.resolve(c)";
  const w = wordDiff(a, b);
  assert.deepEqual(w.old.map(([s, e]) => a.slice(s, e)), ["templates", "get"]);
  assert.deepEqual(w.new.map(([s, e]) => b.slice(s, e)), ["engine", "resolve"]);
  assert.deepEqual(wordDiff("same", "same"), { old: [], new: [] });
});

test("foldRows folds a 40-line same run into 3 + fold(34) + 3", () => {
  const rows = [chg(1), ...sameRows(40, 2), chg(42)];
  const d = foldRows(rows, new Set());
  assert.deepEqual(d.map((r) => r.kind),
    ["changed", "same", "same", "same", "fold", "same", "same", "same", "changed"]);
  const fold = d[4];
  assert.equal(fold.count, 34);
  assert.equal(fold.id, 4);
  assert.equal(d[5].old.n, 39);
});

test("foldRows keeps a run of 6 unfolded", () => {
  const rows = [chg(1), ...sameRows(6, 2), chg(8)];
  const d = foldRows(rows, new Set());
  assert.equal(d.length, rows.length);
  assert.ok(d.every((r) => r.kind !== "fold"));
});

test('foldRows("all") has no fold rows', () => {
  const rows = [chg(1), ...sameRows(40, 2), chg(42)];
  const d = foldRows(rows, "all");
  assert.equal(d.length, rows.length);
  assert.ok(d.every((r) => r.kind !== "fold"));
});

test("foldRows expands only the given id", () => {
  const rows = [chg(1), ...sameRows(40, 2), chg(42), ...sameRows(40, 43), chg(83)];
  const folded = foldRows(rows, new Set()).filter((r) => r.kind === "fold");
  assert.equal(folded.length, 2);
  const d = foldRows(rows, new Set([folded[0].id]));
  const left = d.filter((r) => r.kind === "fold");
  assert.equal(left.length, 1);
  assert.equal(left[0].id, folded[1].id);
  assert.equal(d.length, rows.length - 34 + 1);
});

test("foldRows edge runs keep context only next to a change", () => {
  const rows = [...sameRows(20), chg(21), ...sameRows(20, 22)];
  const d = foldRows(rows, new Set());
  assert.deepEqual(d.map((r) => r.kind),
    ["fold", "same", "same", "same", "changed", "same", "same", "same", "fold"]);
  assert.equal(d[0].count, 17);
  assert.equal(d[0].id, 0);
  assert.equal(d[8].count, 17);
  assert.equal(d[8].id, 24);
  // a start run just over the context leaves a small fold
  assert.equal(foldRows([...sameRows(4), chg(5)], new Set())[0].count, 1);
  // no changes at all: nothing folds
  assert.equal(foldRows(sameRows(50), new Set()).length, 50);
});

test("changeStarts finds each block start", () => {
  const rows = [chg(1), chg(2), ...sameRows(40, 3), { kind: "added", old: null, new: { n: 43, text: "x" } },
    { kind: "removed", old: { n: 43, text: "y" }, new: null }, ...sameRows(2, 44), chg(46)];
  const d = foldRows(rows, new Set());
  const starts = changeStarts(d);
  assert.deepEqual(starts, [0, 9, 13]);
  assert.deepEqual(changeStarts([chg(1), { kind: "doc" }, chg(2)]), [0, 2]);
  assert.deepEqual(changeStarts([]), []);
});

test("LARGE_DIFF", () => assert.equal(LARGE_DIFF, 5000));

test("wordDiff falls back to one range per side above WORD_DIFF_CELLS", () => {
  assert.equal(WORD_DIFF_CELLS, 250000);
  const mid = (c) => Array(10000).fill(c).join(" ");
  const a = "head " + mid("x") + " tail";
  const b = "head " + mid("y") + " tail";
  const t0 = performance.now();
  const w = wordDiff(a, b);
  assert.ok(performance.now() - t0 < 100);
  assert.deepEqual(w.old, [[5, a.length - 5]]);
  assert.deepEqual(w.new, [[5, b.length - 5]]);
  assert.equal(a.slice(0, 5), "head ");
  assert.equal(a.slice(a.length - 5), " tail");
});
