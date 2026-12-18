import { test } from "node:test";
import assert from "node:assert/strict";
import {
  colorSides, paintLine, unifiedLines, baseKey, clampWidth, reviewFiles,
  treeMove, firstFile, reviewShown, filterBranches, TREE_WIDTH, middleTruncate,
} from "../mods/grand-neos/viewmodel.js";
import { parseDiff, foldRows, changeStarts } from "../mods/grand-neos/diffmodel.js";
import { languageFor } from "../mods/grand-neos/highlight.js";

const same = (o, n, text) => ({ kind: "same", old: { n: o, text }, new: { n, text } });
const kinds = (spans) => spans.map((s) => s.kind);

test("colorSides keeps block-comment state per side across changed rows", () => {
  // Old side opens a comment on a removed line; the new side never does.
  const rows = [
    { kind: "removed", old: { n: 1, text: "/* open" }, new: null },
    { kind: "added", old: null, new: { n: 1, text: "int a;" } },
    same(2, 2, "still"),
  ];
  colorSides(rows, languageFor("A.java"));
  assert.deepEqual(kinds(rows[0].oldSpans), ["comment"]);
  assert.equal(rows[0].newSpans, undefined);
  assert.ok(rows[1].newSpans.some((s) => s.kind === "keyword"));
  assert.deepEqual(kinds(rows[2].oldSpans), ["comment"], "old side still inside the comment");
  assert.ok(!rows[2].newSpans.some((s) => s.kind === "comment"), "new side is not");
});

test("colorSides runs over hidden lines too, so folds do not break comments", () => {
  const rows = [
    { kind: "changed", old: { n: 1, text: "x" }, new: { n: 1, text: "y" }, words: { old: [[0, 1]], new: [[0, 1]] } },
    same(2, 2, "/*"),
    ...[3, 4, 5, 6, 7, 8, 9, 10].map((n) => same(n, n, "body")),
    same(11, 11, "*/"),
    same(12, 12, "code"),
    { kind: "added", old: null, new: { n: 13, text: "z" } },
  ];
  colorSides(rows, languageFor("A.java"));
  const display = foldRows(rows, new Set());
  assert.ok(display.some((r) => r.kind === "fold"));
  const last = display[display.length - 3];
  assert.equal(last.new.text, "*/");
  assert.deepEqual(kinds(last.newSpans), ["comment"]);
});

test("colorSides gives plain spans when the language is unknown", () => {
  const rows = [same(1, 1, "hello")];
  colorSides(rows, null);
  assert.deepEqual(rows[0].oldSpans, [{ kind: "plain", text: "hello" }]);
  assert.deepEqual(rows[0].newSpans, [{ kind: "plain", text: "hello" }]);
});

test("paintLine splits spans at word ranges and marks them", () => {
  const spans = [{ kind: "keyword", text: "int" }, { kind: "plain", text: " foo;" }];
  assert.deepEqual(paintLine(spans, [[2, 6]]), [
    { kind: "keyword", text: "in", hl: false },
    { kind: "keyword", text: "t", hl: true },
    { kind: "plain", text: " fo", hl: true },
    { kind: "plain", text: "o;", hl: false },
  ]);
});

test("paintLine expands tabs after splitting, so raw-text ranges stay right", () => {
  // Raw "\tab": the range [1,2] is "a". Tabs go to the next 4-column stop.
  const out = paintLine([{ kind: "plain", text: "\tab" }], [[1, 2]]);
  assert.deepEqual(out, [
    { kind: "plain", text: "    ", hl: false },
    { kind: "plain", text: "a", hl: true },
    { kind: "plain", text: "b", hl: false },
  ]);
  // A tab mid-line goes to the next stop from the running column.
  assert.equal(paintLine([{ kind: "plain", text: "ab" }, { kind: "string", text: "\tc" }]).map((s) => s.text).join(""), "ab  c");
});

test("paintLine caps very long lines", () => {
  const out = paintLine([{ kind: "plain", text: "x".repeat(50) }], [], 10);
  assert.equal(out.map((s) => s.text).join(""), "x".repeat(10) + "…");
});

test("unifiedLines puts a block's old sides before its new sides", () => {
  const text = [
    "diff --git a/f b/f", "--- a/f", "+++ b/f", "@@ -1,4 +1,4 @@",
    " keep", "-a1", "-a2", "+b1", "+b2", "+b3", " end",
  ].join("\n");
  const display = foldRows(parseDiff(text).rows, new Set());
  const lines = unifiedLines(display);
  assert.deepEqual(lines.map((l) => [l.kind, l.side]), [
    ["same", "both"],
    ["changed", "old"], ["changed", "old"],
    ["changed", "new"], ["changed", "new"], ["added", "new"],
    ["same", "both"],
  ]);
  assert.equal(lines[1].row.old.text, "a1");
  assert.equal(lines[3].row.new.text, "b1");
  assert.deepEqual(changeStarts(lines), [1]);
});

test("unifiedLines keeps fold rows", () => {
  const rows = [
    { kind: "added", old: null, new: { n: 1, text: "x" } },
    ...Array.from({ length: 10 }, (_, i) => same(i + 1, i + 2, "s")),
  ];
  const lines = unifiedLines(foldRows(rows, new Set()));
  assert.equal(lines[0].side, "new");
  assert.ok(lines.some((l) => l.kind === "fold" && l.row.count > 0));
});

test("baseKey is root|branch, HEAD when detached", () => {
  assert.equal(baseKey("/r", "story/x"), "/r|story/x");
  assert.equal(baseKey("/r", null), "/r|HEAD");
});

test("clampWidth keeps the tree between 160 and 480, default 260", () => {
  assert.equal(TREE_WIDTH, 260);
  assert.equal(clampWidth(100), 160);
  assert.equal(clampWidth(900), 480);
  assert.equal(clampWidth(300.4), 300);
  assert.equal(clampWidth(undefined), 260);
  assert.equal(clampWidth("x"), 260);
});

test("reviewFiles drops nested repos and submodules (paths ending in /)", () => {
  const files = [{ path: "a.txt", status: "A" }, { path: "sub/", status: "A" }, { path: "b/c.js", status: "M" }];
  assert.deepEqual(reviewFiles(files).map((f) => f.path), ["a.txt", "b/c.js"]);
});

const treeRows = [
  { depth: 0, kind: "dir", path: "src", label: "src" },
  { depth: 1, kind: "dir", path: "src/a", label: "a" },
  { depth: 2, kind: "file", path: "src/a/A.java", label: "A.java", status: "M" },
  { depth: 1, kind: "file", path: "src/B.java", label: "B.java", status: "A" },
  { depth: 0, kind: "file", path: "README.md", label: "README.md", status: "D" },
];

test("treeMove: up and down move and clamp; unknown selection starts at the first row", () => {
  assert.deepEqual(treeMove(treeRows, "src/a", "down", new Set()), { sel: "src/a/A.java" });
  assert.deepEqual(treeMove(treeRows, "src", "up", new Set()), { sel: "src" });
  assert.deepEqual(treeMove(treeRows, "README.md", "down", new Set()), { sel: "README.md" });
  assert.deepEqual(treeMove(treeRows, "gone", "down", new Set()), { sel: "src" });
  assert.deepEqual(treeMove([], null, "down", new Set()), { sel: null });
});

test("treeMove: left folds an open folder, else goes to the parent", () => {
  assert.deepEqual(treeMove(treeRows, "src/a", "left", new Set()), { sel: "src/a", collapse: "src/a" });
  assert.deepEqual(treeMove(treeRows, "src/a/A.java", "left", new Set()), { sel: "src/a" });
  assert.deepEqual(treeMove(treeRows, "src/a", "left", new Set(["src/a"])), { sel: "src" });
  assert.deepEqual(treeMove(treeRows, "README.md", "left", new Set()), { sel: "README.md" });
});

test("treeMove: right unfolds a folded folder, else enters it", () => {
  assert.deepEqual(treeMove(treeRows, "src", "right", new Set(["src"])), { sel: "src", expand: "src" });
  assert.deepEqual(treeMove(treeRows, "src", "right", new Set()), { sel: "src/a" });
  assert.deepEqual(treeMove(treeRows, "src/B.java", "right", new Set()), { sel: "src/B.java" });
});

test("firstFile is the first file row", () => {
  assert.equal(firstFile(treeRows), "src/a/A.java");
  assert.equal(firstFile([]), null);
});

test("reviewShown: the space is shown and its Review tab is the selected one", () => {
  const spaces = [
    { id: "s1", active: true, tabs: [{ id: "t1", active: false }, { id: "t2", active: true }] },
    { id: "s2", active: false, tabs: [{ id: "t3", active: true }] },
  ];
  const panes = [{ pane: "p1", tab: "t1", terminal: "x" }, { pane: "p2", tab: "t2", terminal: null, mod: "grand-neos" },
    { pane: "p3", tab: "t3", terminal: null, mod: "grand-neos" }];
  assert.equal(reviewShown(spaces, panes, "s1"), true);
  assert.equal(reviewShown(spaces, panes, "s2"), false, "space not shown");
  const t1 = spaces.map((s) => s.id === "s1" ? { ...s, tabs: [{ id: "t1", active: true }, { id: "t2", active: false }] } : s);
  assert.equal(reviewShown(t1, panes, "s1"), false, "another tab selected");
  assert.equal(reviewShown(spaces, panes, "gone"), false);
});

test("filterBranches matches case-insensitively and caps the list", () => {
  const list = ["develop", "origin/develop", "story/SQSQ-1", "main"];
  assert.deepEqual(filterBranches(list, "DEV"), ["develop", "origin/develop"]);
  assert.deepEqual(filterBranches(list, ""), list);
  assert.equal(filterBranches(Array.from({ length: 500 }, (_, i) => `b${i}`), "", 200).length, 200);
});

test("middleTruncate keeps the start and the end of a long branch name", () => {
  assert.equal(middleTruncate("develop"), "develop");
  assert.equal(middleTruncate("story/SQSQ-2023-candidate-message-kinds"), "story/SQSQ-2023-…didate-message-kinds");
  assert.equal(middleTruncate("abcdefghij", 3, 3), "abc…hij");
});

// ---- Task 8: navigation, horizontal scroll, rendered javadoc --------------------------------------

import {
  jumpTarget, changeLabel, anchorRow, clampScroll, lineColumns, longestColumns,
  insertDocs, withBase, rowSizes, stripRows, MAX_COLS,
} from "../mods/grand-neos/viewmodel.js";

const fileRows = [
  { kind: "dir", path: "src" },
  { kind: "file", path: "src/A.java" },
  { kind: "file", path: "src/B.java" },
];

test("jumpTarget moves to the next and previous change inside the file", () => {
  assert.deepEqual(jumpTarget(3, 0, 1, fileRows, "src/A.java"), { change: 1 });
  assert.deepEqual(jumpTarget(3, 2, -1, fileRows, "src/A.java"), { change: 1 });
});

test("jumpTarget crosses into the next file at its first change, the previous at its last", () => {
  assert.deepEqual(jumpTarget(3, 2, 1, fileRows, "src/A.java"), { file: "src/B.java", edge: "first" });
  assert.deepEqual(jumpTarget(2, 0, -1, fileRows, "src/B.java"), { file: "src/A.java", edge: "last" });
  // A file with no changes (binary, large) crosses at once.
  assert.deepEqual(jumpTarget(0, 0, 1, fileRows, "src/A.java"), { file: "src/B.java", edge: "first" });
});

test("jumpTarget stays put with no next or previous file", () => {
  assert.equal(jumpTarget(3, 2, 1, fileRows, "src/B.java"), null);
  assert.equal(jumpTarget(3, 0, -1, fileRows, "src/A.java"), null);
  assert.equal(jumpTarget(0, 0, 1, [], null), null);
});

test("changeLabel numbers changes from 1, 0/0 with none", () => {
  assert.equal(changeLabel(0, 4), "change 1/4");
  assert.equal(changeLabel(3, 4), "change 4/4");
  assert.equal(changeLabel(0, 0), "change 0/0");
});

test("anchorRow picks the row to centre so the target sits a third from the top", () => {
  // 20 px rows, 600 px view: the target's top must be 200 px down, so the centred row's middle
  // (300 px down) should be 100 px below the target's top. Rows 44 and 45 are 10 px off; the first wins.
  assert.equal(anchorRow(20, 100, 40, 600), 44);
  // Variable heights: row 41 is 200 px tall; its middle (120 px down) is the nearest.
  const sizes = Array.from({ length: 100 }, (_, i) => (i === 41 ? 200 : 20));
  assert.equal(anchorRow(sizes, 100, 40, 600), 41);
  // Clamped to the last row; with no viewport yet, the target itself.
  assert.equal(anchorRow(20, 42, 40, 600), 41);
  assert.equal(anchorRow(20, 100, 40, 0), 40);
});

test("clampScroll keeps the offset between 0 and longest line minus the column", () => {
  assert.equal(clampScroll(50, 1000, 400), 50);
  assert.equal(clampScroll(900, 1000, 400), 600);
  assert.equal(clampScroll(-10, 1000, 400), 0);
  assert.equal(clampScroll(30, 300, 400), 0, "a line that fits never scrolls");
});

test("lineColumns expands tabs to 4-column stops and caps at MAX_COLS", () => {
  assert.equal(lineColumns("ab"), 2);
  assert.equal(lineColumns("\tx"), 5);
  assert.equal(lineColumns("ab\tx"), 5);
  assert.equal(lineColumns("x".repeat(MAX_COLS + 50)), MAX_COLS + 1, "capped, plus the ellipsis");
});

test("longestColumns covers both sides, skips folds and rendered docs", () => {
  const lines = [
    same(1, 1, "short"),
    { kind: "removed", old: { n: 2, text: "x".repeat(30) }, new: null },
    { kind: "fold", id: 3, count: 9 },
    { kind: "doc", lines: [[{ kind: "docprose", text: "y".repeat(80) }]] },
    { kind: "added", old: null, new: { n: 2, text: "z".repeat(12) } },
  ];
  assert.equal(longestColumns(lines), 30);
  // Unified lines wrap their row.
  assert.equal(longestColumns(unifiedLines(lines)), 30);
});

const javaRows = (texts, from = 1) => texts.map((text, i) => same(from + i, from + i + 10, text));

test("insertDocs renders a javadoc inside a same run as one doc row", () => {
  const display = [
    ...javaRows(["class A {", "  /**", "   * Says hello.", "   * @return the greeting", "   */"]),
    { kind: "changed", old: { n: 6, text: "  String a() {" }, new: { n: 16, text: "  String b() {" }, words: { old: [], new: [] } },
  ];
  const out = insertDocs(display);
  assert.equal(out.length, 3);
  assert.equal(out[0], display[0], "rows outside a comment are the same objects");
  const doc = out[1];
  assert.equal(doc.kind, "doc");
  assert.equal(doc.docHead, true);
  assert.equal(doc.doc, true, "docIcon tells a rendered row from source by r.doc");
  assert.equal(doc.docKey, "same:12", "keyed by the first new line number");
  assert.equal(doc.old.n, 2);
  assert.equal(doc.new.n, 12);
  assert.ok(doc.lines.length >= 2, "description and the Returns line");
  assert.ok(doc.lines.every((spans) => Array.isArray(spans)));
  assert.equal(out[2], display[5]);
  // Doc rows never count as changes.
  assert.deepEqual(changeStarts(out), [2]);
});

test("insertDocs keeps a javadoc that has a changed line as source", () => {
  const display = [
    ...javaRows(["  /**", "   * Old words."]),
    { kind: "changed", old: { n: 3, text: "   * x */" }, new: { n: 13, text: "   * y */" }, words: { old: [], new: [] } },
    ...javaRows(["  void f() {}"], 4),
  ];
  const out = insertDocs(display);
  assert.equal(out.length, display.length);
  assert.ok(out.every((r) => r.kind !== "doc"));
});

test("insertDocs keeps a javadoc cut by a fold as source", () => {
  const display = [
    ...javaRows(["  /**", "   * One."]),
    { kind: "fold", id: 2, count: 10 },
    ...javaRows(["   */", "  void f() {}"], 13),
  ];
  assert.ok(insertDocs(display).every((r) => r.kind !== "doc"));
});

test("insertDocs leaves a comment as tagged source when rendered(key) is false", () => {
  const display = javaRows(["/**", " * Doc.", " */", "int x;"]);
  const out = insertDocs(display, () => false);
  assert.equal(out.length, 4);
  assert.equal(out[0].docKey, "same:11");
  assert.equal(out[0].docHead, true);
  assert.equal(out[1].docHead, false);
  assert.equal(out[0].old.n, 1, "a copy of the source row, with its sides");
  assert.equal(display[0].docKey, undefined, "the display row itself is not changed");
  assert.equal(out[3], display[3]);
});

test("rowSizes: one height when no doc row, else line count times the row height", () => {
  const rows = javaRows(["a", "b"]);
  assert.equal(rowSizes(rows, 20), 20);
  const doc = { kind: "doc", lines: [[], [], []] };
  assert.deepEqual(rowSizes([rows[0], doc, rows[1]], 20), [20, 60, 20]);
  // Unified lines wrap the doc row.
  assert.deepEqual(rowSizes([{ kind: "doc", side: "both", row: doc }], 20), [60]);
});

test("stripRows repeats each row once per row height, so a click maps by y / rh", () => {
  const a = same(1, 1, "a");
  const doc = { kind: "doc", docKey: "same:2", docHead: true, lines: [[], []] };
  const strip = stripRows([a, doc, { kind: "doc", side: "both", row: doc }]);
  assert.equal(strip.length, 5);
  assert.equal(strip[0], a);
  assert.equal(strip[1], doc);
  assert.equal(strip[2], doc);
  assert.equal(strip[3], doc, "a unified line maps to its row");
});

import { wheelAxis } from "../mods/grand-neos/viewmodel.js";

test("wheelAxis: sideways only for a mostly sideways gesture or with shift", () => {
  assert.equal(wheelAxis(12, 0, false), "x");
  assert.equal(wheelAxis(-5, 2, false), "x");
  assert.equal(wheelAxis(2, -30, false), "y", "x noise in a vertical scroll stays vertical");
  assert.equal(wheelAxis(3, 3, false), "y", "a tie stays vertical");
  assert.equal(wheelAxis(0, 0, false), "y");
  assert.equal(wheelAxis(0, -20, true), "x", "shift turns a wheel sideways");
});

test("withBase sets, replaces and drops one repo|branch key", () => {
  assert.deepEqual(withBase(undefined, "r|b", "main"), { "r|b": "main" });
  assert.deepEqual(withBase({ "r|b": "old", "x|y": "z" }, "r|b", "main"), { "r|b": "main", "x|y": "z" });
  assert.deepEqual(withBase({ "r|b": "old", "x|y": "z" }, "r|b", null), { "x|y": "z" });
  assert.deepEqual(withBase("junk", "r|b", null), {});
});

test("oneSided: an added or deleted file, not a mixed one", async () => {
  const { oneSided } = await import("../mods/grand-neos/viewmodel.js");
  const add = { kind: "added", new: { n: 1 } }, del = { kind: "removed", old: { n: 1 } }, same = { kind: "same", old: { n: 1 }, new: { n: 1 } };
  assert.equal(oneSided([add, add]), true);
  assert.equal(oneSided([del]), true);
  assert.equal(oneSided([same, add]), false);
  assert.equal(oneSided([add, del]), false);
  assert.equal(oneSided([]), false);
});
