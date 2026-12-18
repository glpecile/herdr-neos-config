import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  READ, repoRoot, currentBranch, stackBase, defaultBase, branches, changedFiles, fileDiff, findCommit,
} from "../mods/grand-neos/git.js";
import { parseDiff } from "../mods/grand-neos/diffmodel.js";

const tmp = [];
after(() => { for (const d of tmp) fs.rmSync(d, { recursive: true, force: true }); });

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}
function write(root, rel, text) {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
}
// A throwaway repo on branch main. With `commit`, it has one commit that adds `files`.
function makeRepo({ commit = true, files = { "a.txt": "one\ntwo\n" } } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "review-git-")));
  tmp.push(root);
  git(root, "-c", "init.defaultBranch=main", "init", "-q");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "commit.gpgsign", "false");
  if (commit) {
    for (const [f, t] of Object.entries(files)) write(root, f, t);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "init");
  }
  return root;
}
const commitAll = (root, msg) => { git(root, "add", "-A"); git(root, "commit", "-q", "-m", msg); };
const byPath = files => Object.fromEntries(files.map(f => [f.path, f]));

const STACK = JSON.stringify({
  stacks: [{ trunk: { branch: "main" }, branches: [{ branch: "feat-a" }, { branch: "feat-b" }] }],
});

test("READ is the read-only prefix", () => {
  assert.deepEqual(READ, ["--no-optional-locks", "-c", "core.fsmonitor=false"]);
});

test("stackBase returns the branch below", () => {
  assert.equal(stackBase(STACK, "feat-b"), "feat-a");
});

test("stackBase returns trunk for the first branch", () => {
  assert.equal(stackBase(STACK, "feat-a"), "main");
});

test("stackBase returns null for trunk", () => {
  assert.equal(stackBase(STACK, "main"), null);
});

test("stackBase returns null on bad JSON", () => {
  assert.equal(stackBase("{nope", "feat-a"), null);
  assert.equal(stackBase("{}", "feat-a"), null);
  assert.equal(stackBase(STACK, "other"), null);
});

test("repoRoot of a non-repo is null", async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "review-git-")));
  tmp.push(dir);
  assert.equal(await repoRoot(dir), null);
  assert.equal(await repoRoot(path.join(dir, "missing")), null);
});

test("repoRoot finds the top level from a subfolder", async () => {
  const root = makeRepo({ files: { "sub/x.txt": "x\n" } });
  assert.equal(await repoRoot(path.join(root, "sub")), root);
});

test("currentBranch is null on detached HEAD", async () => {
  const root = makeRepo();
  assert.equal(await currentBranch(root), "main");
  git(root, "checkout", "-q", "--detach");
  assert.equal(await currentBranch(root), null);
});

test("defaultBase prefers the stack", async () => {
  const root = makeRepo();
  git(root, "branch", "feat-a");
  git(root, "checkout", "-q", "-b", "feat-b");
  fs.writeFileSync(path.join(root, ".git", "gh-stack"), STACK);
  assert.deepEqual(await defaultBase(root, "feat-b"), { ref: "feat-a", source: "stack" });
  // First in the stack: the trunk.
  git(root, "checkout", "-q", "feat-a");
  assert.deepEqual(await defaultBase(root, "feat-a"), { ref: "main", source: "stack" });
});

test("defaultBase uses origin/<b> when the stack branch is not local", async () => {
  const root = makeRepo();
  git(root, "checkout", "-q", "-b", "feat-b");
  git(root, "update-ref", "refs/remotes/origin/feat-a", git(root, "rev-parse", "main"));
  fs.writeFileSync(path.join(root, ".git", "gh-stack"), STACK);
  assert.deepEqual(await defaultBase(root, "feat-b"), { ref: "origin/feat-a", source: "stack" });
});

test("defaultBase uses origin/HEAD when set", async () => {
  const root = makeRepo();
  const sha = git(root, "rev-parse", "main");
  git(root, "update-ref", "refs/remotes/origin/trunk", sha);
  git(root, "update-ref", "refs/remotes/origin/develop", sha);
  git(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
  git(root, "checkout", "-q", "-b", "feat");
  assert.deepEqual(await defaultBase(root, "feat"), { ref: "origin/trunk", source: "default" });
});

test("defaultBase falls back to main when origin/HEAD is unset", async () => {
  const root = makeRepo();
  git(root, "checkout", "-q", "-b", "feat");
  assert.deepEqual(await defaultBase(root, "feat"), { ref: "main", source: "default" });
  git(root, "update-ref", "refs/remotes/origin/main", git(root, "rev-parse", "main"));
  assert.deepEqual(await defaultBase(root, "feat"), { ref: "origin/main", source: "default" });
});

test("defaultBase on detached HEAD", async () => {
  const root = makeRepo();
  git(root, "checkout", "-q", "--detach");
  assert.deepEqual(await defaultBase(root, null), { ref: "main", source: "default" });
});

test("defaultBase is null when no candidate exists", async () => {
  const root = makeRepo();
  git(root, "branch", "-m", "work");
  assert.equal(await defaultBase(root, "work"), null);
});

test("branches lists local and origin branches", async () => {
  const root = makeRepo();
  git(root, "branch", "feat");
  const sha = git(root, "rev-parse", "main");
  git(root, "update-ref", "refs/remotes/origin/main", sha);
  git(root, "update-ref", "refs/remotes/origin/other", sha);
  git(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  assert.deepEqual((await branches(root)).sort(), ["feat", "main", "origin/main", "origin/other"]);
});

test("findCommit finds a commit by full hash, short hash or rev, with its subject", async () => {
  const root = makeRepo();
  write(root, "b.txt", "b\n");
  commitAll(root, "Add b: the second one");
  const first = git(root, "rev-parse", "HEAD~1");
  const want = { hash: first, short: first.slice(0, 7), subject: "init" };
  assert.deepEqual(await findCommit(root, first), want);
  assert.deepEqual(await findCommit(root, first.slice(0, 6)), want);
  assert.deepEqual(await findCommit(root, "HEAD~1"), want);
  assert.equal((await findCommit(root, " HEAD ")).subject, "Add b: the second one");
});

test("findCommit is null for no commit, and never reads text as an option", async () => {
  const root = makeRepo();
  for (const text of ["", "   ", "zzzz", "deadbeef", "--all", "-h", "a b", "HEAD:a.txt"]) {
    assert.equal(await findCommit(root, text), null, text);
  }
});

test("changedFiles branch from a commit lists what changed after it", async () => {
  const root = makeRepo({ files: { "a.txt": "a\n" } });
  write(root, "b.txt", "b\n");
  commitAll(root, "add b");
  const from = git(root, "rev-parse", "HEAD");
  write(root, "c.txt", "c\n");
  commitAll(root, "add c");
  write(root, "a.txt", "a2\n");
  const { files, mergeBase } = await changedFiles(root, "branch", from);
  assert.equal(mergeBase, from);
  assert.deepEqual(files.map(f => `${f.status} ${f.path}`).sort(), ["A c.txt", "M a.txt"]);
});

test("changedFiles uncommitted lists modified, deleted and untracked", async () => {
  const root = makeRepo({ files: { "m.txt": "m\n", "d.txt": "d\n", "keep.txt": "k\n" } });
  write(root, "m.txt", "m2\n");
  fs.rmSync(path.join(root, "d.txt"));
  write(root, "new.txt", "n\n");
  const { files, mergeBase } = await changedFiles(root, "uncommitted", null);
  assert.equal(mergeBase, "HEAD");
  assert.deepEqual(byPath(files), {
    "m.txt": { path: "m.txt", status: "M" },
    "d.txt": { path: "d.txt", status: "D" },
    "new.txt": { path: "new.txt", status: "A" },
  });
});

test("changedFiles branch includes committed and uncommitted changes since merge-base", async () => {
  const root = makeRepo({ files: { "a.txt": "a\n", "b.txt": "b\n" } });
  const base = git(root, "rev-parse", "main");
  git(root, "checkout", "-q", "-b", "feat");
  write(root, "c.txt", "c\n");
  commitAll(root, "add c");
  // main moves on: its change is not part of the branch.
  git(root, "checkout", "-q", "main");
  write(root, "other.txt", "o\n");
  commitAll(root, "main moves");
  git(root, "checkout", "-q", "feat");
  write(root, "a.txt", "a2\n"); // uncommitted
  write(root, "u.txt", "u\n"); // untracked
  const { files, mergeBase } = await changedFiles(root, "branch", "main");
  assert.equal(mergeBase, base);
  assert.deepEqual(files.map(f => `${f.status} ${f.path}`).sort(), ["A c.txt", "A u.txt", "M a.txt"]);
});

test("changedFiles branch reports renames with oldPath", async () => {
  const root = makeRepo({ files: { "old name.txt": "line1\nline2\nline3\nline4\n" } });
  git(root, "checkout", "-q", "-b", "feat");
  git(root, "mv", "old name.txt", "new name.txt");
  commitAll(root, "rename");
  const { files, mergeBase } = await changedFiles(root, "branch", "main");
  assert.deepEqual(files, [{ path: "new name.txt", status: "R", oldPath: "old name.txt" }]);
  const text = await fileDiff(root, mergeBase, files[0]);
  assert.match(text, /rename from old name\.txt/);
  assert.match(text, /rename to new name\.txt/);
});

test("changedFiles branch throws when there is no merge-base", async () => {
  const root = makeRepo();
  git(root, "checkout", "-q", "--orphan", "island");
  git(root, "rm", "-rf", "-q", ".");
  write(root, "z.txt", "z\n");
  commitAll(root, "unrelated");
  await assert.rejects(() => changedFiles(root, "branch", "main"), { message: "No merge base with main" });
  await assert.rejects(() => changedFiles(root, "branch", "nope"), { message: "No merge base with nope" });
});

test("changedFiles in a repo without commits lists files as added", async () => {
  const root = makeRepo({ commit: false });
  write(root, "x.txt", "x\n");
  write(root, "staged.txt", "s\n");
  git(root, "add", "staged.txt");
  for (const mode of ["uncommitted", "branch"]) {
    const { files, mergeBase } = await changedFiles(root, mode, "main");
    assert.equal(mergeBase, null);
    assert.deepEqual(files.map(f => `${f.status} ${f.path}`).sort(), ["A staged.txt", "A x.txt"]);
  }
  const { files } = await changedFiles(root, "uncommitted", null);
  const staged = await fileDiff(root, null, files.find(f => f.path === "staged.txt"));
  assert.match(staged, /^\+s$/m);
});

test("handles a path with spaces and unicode", async () => {
  const root = makeRepo({ files: { "dir ñ/é file.txt": "v1\n" } });
  write(root, "dir ñ/é file.txt", "v2\n");
  write(root, "dir ñ/nuevo ü.txt", "n\n");
  const { files, mergeBase } = await changedFiles(root, "uncommitted", null);
  assert.deepEqual(files.map(f => `${f.status} ${f.path}`).sort(), ["A dir ñ/nuevo ü.txt", "M dir ñ/é file.txt"]);
  const modified = parseDiff(await fileDiff(root, mergeBase, byPath(files)["dir ñ/é file.txt"]));
  assert.deepEqual(modified.rows.map(r => r.kind), ["changed"]);
  const added = parseDiff(await fileDiff(root, mergeBase, byPath(files)["dir ñ/nuevo ü.txt"]));
  assert.deepEqual(added.rows.map(r => r.kind), ["added"]);
});

test("a path with glob characters is taken literally", async () => {
  const root = makeRepo({ files: { "[a]*.txt": "v1\n", "a.txt": "keep\n" } });
  write(root, "[a]*.txt", "v2\n");
  const { files, mergeBase } = await changedFiles(root, "uncommitted", null);
  assert.deepEqual(files, [{ path: "[a]*.txt", status: "M" }]);
  const text = await fileDiff(root, mergeBase, files[0]);
  assert.match(text, /^\+v2$/m);
  assert.doesNotMatch(text, /keep/);
});

test("empty untracked file", async () => {
  const root = makeRepo();
  write(root, "empty.txt", "");
  const { files, mergeBase } = await changedFiles(root, "uncommitted", null);
  assert.deepEqual(files, [{ path: "empty.txt", status: "A" }]);
  const text = await fileDiff(root, mergeBase, files[0]);
  assert.deepEqual(parseDiff(text), { binary: false, rows: [] });
});

test("fileDiff of an untracked file is all added", async () => {
  const root = makeRepo();
  write(root, "n.txt", "l1\nl2\nl3\n");
  const { files, mergeBase } = await changedFiles(root, "uncommitted", null);
  const { rows } = parseDiff(await fileDiff(root, mergeBase, files[0]));
  assert.deepEqual(rows.map(r => [r.kind, r.new.text]), [["added", "l1"], ["added", "l2"], ["added", "l3"]]);
});

test("fileDiff of a tracked file has full context", async () => {
  const body = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n") + "\n";
  const root = makeRepo({ files: { "big.txt": body } });
  write(root, "big.txt", body.replace("line 20\n", "changed\n"));
  const { files, mergeBase } = await changedFiles(root, "uncommitted", null);
  const { rows } = parseDiff(await fileDiff(root, mergeBase, files[0]));
  assert.equal(rows.length, 40);
  assert.equal(rows.filter(r => r.kind !== "same").length, 1);
});

test("changedFiles does not write under .git", async () => {
  const root = makeRepo();
  write(root, "a.txt", "changed\n");
  const before = fs.statSync(path.join(root, ".git", "index")).mtimeMs;
  await changedFiles(root, "uncommitted", null);
  assert.equal(fs.statSync(path.join(root, ".git", "index")).mtimeMs, before);
});

test("changedFiles counts added and removed lines, untracked included", async () => {
  const root = makeRepo({ files: { "a.txt": "1\n2\n3\n", "gone.txt": "x\ny\n" } });
  git(root, "checkout", "-q", "-b", "feat");
  write(root, "a.txt", "1\nTWO\n3\n4\n"); // +2 -1
  fs.rmSync(path.join(root, "gone.txt")); // -2
  commitAll(root, "edit");
  write(root, "u.txt", "u1\nu2\nu3\n"); // untracked +3
  const { added, removed } = await changedFiles(root, "branch", "main");
  assert.deepEqual({ added, removed }, { added: 5, removed: 3 });
});
