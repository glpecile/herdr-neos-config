import { test } from "node:test";
import assert from "node:assert/strict";
import {
  commentsFor, withComment, withoutComment, clearComments, insertComments, commentsMessage, agentFor,
} from "../mods/grand-neos/comments.js";

const c = (id, path, side, n, text, code = "") => ({ id, path, side, n, text, code });

test("comments are kept per worktree root, other roots untouched", () => {
  let map = withComment(undefined, "/w/a", c("1", "x.js", "new", 3, "hola"));
  map = withComment(map, "/w/b", c("2", "y.js", "new", 1, "chau"));
  map = withComment(map, "/w/a", c("3", "x.js", "old", 2, "otro"));
  assert.deepEqual(commentsFor(map, "/w/a").map(k => k.id), ["1", "3"]);
  map = withoutComment(map, "/w/a", "1");
  assert.deepEqual(commentsFor(map, "/w/a").map(k => k.id), ["3"]);
  map = clearComments(map, "/w/a");
  assert.deepEqual(commentsFor(map, "/w/a"), []);
  assert.deepEqual(commentsFor(map, "/w/b").map(k => k.id), ["2"]);
  assert.deepEqual(commentsFor("junk", "/w/a"), []);
});

const row = (kind, o, n) => ({ kind, old: o ? { n: o, text: "o" } : null, new: n ? { n, text: "n" } : null });

test("insertComments puts each comment, then the draft, after its line (side by side)", () => {
  const lines = [row("same", 1, 1), row("changed", 2, 2), row("added", null, 3), { kind: "fold", id: 9, count: 4 }];
  const out = insertComments(lines, [c("a", "f", "new", 2, "x"), c("b", "f", "old", 2, "y"), c("z", "other", "new", 1, "no")],
    { path: "f", side: "new", n: 3 }, "f");
  assert.deepEqual(out.map(l => l.kind === "comment" ? `c:${l.comment.id}` : l.kind), ["same", "changed", "c:a", "c:b", "added", "draft", "fold"]);
});

test("insertComments matches unified lines by their side", () => {
  const ch = row("changed", 2, 2);
  const lines = [{ kind: "changed", side: "old", row: ch }, { kind: "changed", side: "new", row: ch }, { kind: "same", side: "both", row: row("same", 3, 3) }];
  const out = insertComments(lines, [c("o", "f", "old", 2, "x"), c("n", "f", "new", 2, "y"), c("s", "f", "new", 3, "z")], null, "f");
  assert.deepEqual(out.map(l => l.kind === "comment" ? `c:${l.comment.id}` : `${l.kind}:${l.side}`),
    ["changed:old", "c:o", "changed:new", "c:n", "same:both", "c:s"]);
});

test("commentsMessage groups by file and line, with the code for context", () => {
  const msg = commentsMessage("story/X", [
    c("2", "b.java", "new", 9, "falta null", "if (x) {"),
    c("1", "a.java", "new", 40, "renombrar", "int foo;"),
    c("3", "a.java", "old", 7, "¿por qué se borra?", "bar();"),
  ]);
  assert.equal(msg, [
    "Review comments (branch story/X):",
    "- a.java:7 (old version: `bar();`): ¿por qué se borra?",
    "- a.java:40 (`int foo;`): renombrar",
    "- b.java:9 (`if (x) {`): falta null",
  ].join("\n"));
});

test("agentFor picks an agent whose folder is inside the root, preferring the space and the target", () => {
  const panes = [
    { pane: "p1", cwd: "/repo" }, { pane: "p2", cwd: "/w/a" }, { pane: "p3", cwd: "/w/a/sub" }, { pane: "p4", cwd: "/w/ab" },
  ];
  const agents = [
    { pane: "p1", space: "s1", address: "t1" }, { pane: "p4", space: "s1", address: "t4" },
    { pane: "p2", space: "s2", address: "t2" }, { pane: "p3", space: "s1", address: "t3" },
  ];
  assert.equal(agentFor(panes, agents, "s1", "/w/a", null)?.address, "t3"); // in the space, inside the root (not /w/ab)
  assert.equal(agentFor(panes, agents, "s9", "/w/a", "/w/a")?.address, "t2"); // other spaces; exact target first
  assert.equal(agentFor(panes, agents, "s1", "/nope", null), null);
});

test("comment rows inside a change do not split it", async () => {
  const { changeStarts } = await import("../mods/grand-neos/diffmodel.js");
  const rows = [{ kind: "same" }, { kind: "added" }, { kind: "comment" }, { kind: "draft" }, { kind: "added" }, { kind: "same" }];
  assert.deepEqual(changeStarts(rows), [1]);
});

test("selectRange spans lines on one side and skips lines without a number there", async () => {
  const { selectRange, inRange } = await import("../mods/grand-neos/comments.js");
  const lines = [row("same", 1, 1), row("removed", 2, null), row("added", null, 2), row("added", null, 3), row("same", 3, 4)];
  assert.deepEqual(selectRange(lines, 3, 0, "new"), { side: "new", n: 1, n2: 3, code: "n" });
  assert.deepEqual(selectRange(lines, 1, 1, "old"), { side: "old", n: 2, n2: null, code: "o" });
  assert.equal(selectRange(lines, 2, 3, "old"), null);
  assert.equal(inRange(lines[2], { side: "new", n: 1, n2: 3 }), true);
  assert.equal(inRange(lines[4], { side: "new", n: 1, n2: 3 }), false);
});

test("a range comment sits after its last line and says n-n2", () => {
  const lines = [row("same", 1, 1), row("added", null, 2), row("added", null, 3)];
  const out = insertComments(lines, [c("r", "f", "new", 1, "rango")].map(k => ({ ...k, n2: 3 })), null, "f");
  assert.deepEqual(out.map(l => l.kind), ["same", "added", "added", "comment"]);
  assert.match(commentsMessage("b", [{ ...c("r", "f", "new", 1, "rango", "x"), n2: 3 }]), /- f:1-3 \(`x`\): rango/);
});

test("unitLines maps each row height to its line", async () => {
  const { unitLines } = await import("../mods/grand-neos/viewmodel.js");
  assert.deepEqual(unitLines([{ kind: "same" }, { kind: "comment" }, { kind: "draft" }, { kind: "same" }]), [0, 1, 1, 2, 2, 2, 3]);
});
