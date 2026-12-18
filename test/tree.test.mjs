import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTree, flattenTree, nextFile } from "../mods/grand-neos/tree.js";

const f = (path, status = "M") => ({ path, status });

test("compacts service/candidatemessage into one folder", () => {
  const root = buildTree([
    f("src/service/candidatemessage/A.java"),
    f("src/service/candidatemessage/B.java", "A"),
    f("README.md"),
  ]);
  assert.equal(root.name, "");
  assert.equal(root.path, "");
  assert.equal(root.dirs.length, 1);
  assert.equal(root.dirs[0].name, "src/service/candidatemessage");
  assert.equal(root.dirs[0].path, "src/service/candidatemessage");
  assert.equal(root.files[0].path, "README.md");
  const rows = flattenTree(root, new Set());
  assert.deepEqual(rows.map((r) => [r.depth, r.kind, r.label]), [
    [0, "dir", "src/service/candidatemessage"],
    [1, "file", "A.java"],
    [1, "file", "B.java"],
    [0, "file", "README.md"],
  ]);
});

test("a folder with files and a subfolder is not compacted", () => {
  const root = buildTree([f("a/x.js"), f("a/b/y.js")]);
  assert.equal(root.dirs[0].name, "a");
  assert.equal(root.dirs[0].dirs[0].name, "b");
  assert.equal(root.dirs[0].dirs[0].path, "a/b");
});

test("folders before files, case-insensitive", () => {
  const root = buildTree([f("b.txt"), f("A.txt"), f("zeta/1.txt"), f("Alpha/1.txt"), f("c.txt", "D")]);
  const rows = flattenTree(root, new Set());
  assert.deepEqual(rows.filter((r) => r.depth === 0).map((r) => r.label), ["Alpha", "zeta", "A.txt", "b.txt", "c.txt"]);
  assert.equal(rows.find((r) => r.label === "c.txt").status, "D");
});

test("collapsed folder hides its children and shows the count", () => {
  const root = buildTree([f("a/x.js"), f("a/b/y.js"), f("a/b/z.js"), f("top.js")]);
  const rows = flattenTree(root, new Set(["a"]));
  assert.deepEqual(rows.map((r) => r.label), ["a", "top.js"]);
  assert.equal(rows[0].count, 3);
  const open = flattenTree(root, new Set());
  assert.equal(open[0].count, undefined);
  assert.equal(open.length, 6);
});

test("nextFile wraps to null at the ends", () => {
  const root = buildTree([f("a/x.js"), f("a/y.js"), f("t.js")]);
  const rows = flattenTree(root, new Set());
  assert.equal(nextFile(rows, "a/x.js", 1), "a/y.js");
  assert.equal(nextFile(rows, "a/y.js", 1), "t.js");
  assert.equal(nextFile(rows, "t.js", 1), null);
  assert.equal(nextFile(rows, "a/x.js", -1), null);
  assert.equal(nextFile(rows, "t.js", -1), "a/y.js");
  assert.equal(nextFile(rows, "nope", 1), "a/x.js");
  assert.equal(nextFile(rows, "nope", -1), "t.js");
  assert.equal(nextFile([], "x", 1), null);
});
