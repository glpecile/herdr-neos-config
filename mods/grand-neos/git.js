// Git layer for the Review tab: repo, base branch, changed files per mode, one file's full-context diff.
// Read-only: every call starts with READ and puts `--` before paths. No fetch, nothing written under .git.
import { exec, readTextFile } from "herdr";

export const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
const DIFF_FLAGS = ["--no-ext-diff", "--no-textconv", "--no-color"];
// Paths are literal names, never globs (a file called `[a]*.txt` must not match others).
const LITERAL = "--literal-pathspecs";
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const git = (root, args) => exec("git", [...READ, ...args], { cwd: root });
const gitOk = async (root, args) => (await git(root, args)).code === 0;
const hasRef = (root, ref) => gitOk(root, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]);

export async function repoRoot(cwd) {
  const r = await git(cwd, ["rev-parse", "--show-toplevel"]);
  const out = r.stdout.trim();
  return r.code === 0 && out ? out : null;
}

// Null when HEAD is detached.
export async function currentBranch(root) {
  const r = await git(root, ["symbolic-ref", "--short", "-q", "HEAD"]);
  const out = r.stdout.trim();
  return r.code === 0 && out ? out : null;
}

// The branch below `branch` in a gh-stack file, or the trunk for the first one. Null when unknown.
export function stackBase(stackJson, branch) {
  let data;
  try { data = JSON.parse(stackJson); } catch { return null; }
  const stacks = Array.isArray(data?.stacks) ? data.stacks : [];
  if (stacks.some(s => s?.trunk?.branch === branch)) return null;
  for (const s of stacks) {
    const names = (Array.isArray(s?.branches) ? s.branches : []).map(b => b?.branch);
    const i = names.indexOf(branch);
    if (i < 0) continue;
    const below = i === 0 ? s?.trunk?.branch : names[i - 1];
    return typeof below === "string" && below ? below : null;
  }
  return null;
}

async function stackFile(root) {
  const r = await git(root, ["rev-parse", "--git-common-dir"]);
  const dir = r.stdout.trim();
  if (r.code !== 0 || !dir) return null;
  const abs = dir.startsWith("/") || /^[A-Za-z]:[\\/]/.test(dir) ? dir : `${root}/${dir}`;
  return readTextFile(`${abs}/gh-stack`);
}

// Local branch first, else origin/<name>.
async function resolveBranch(root, name) {
  if (await hasRef(root, `refs/heads/${name}`)) return name;
  if (await hasRef(root, `refs/remotes/origin/${name}`)) return `origin/${name}`;
  return null;
}

export async function defaultBase(root, branch) {
  if (branch) {
    const text = await stackFile(root);
    const below = text ? stackBase(text, branch) : null;
    const ref = below ? await resolveBranch(root, below) : null;
    if (ref) return { ref, source: "stack" };
  }
  const head = await git(root, ["symbolic-ref", "-q", "refs/remotes/origin/HEAD"]);
  const full = head.stdout.trim();
  if (head.code === 0 && full.startsWith("refs/remotes/") && (await hasRef(root, full))) {
    return { ref: full.slice("refs/remotes/".length), source: "default" };
  }
  for (const name of ["develop", "main", "master"]) {
    if (await hasRef(root, `refs/remotes/origin/${name}`)) return { ref: `origin/${name}`, source: "default" };
  }
  for (const name of ["develop", "main", "master"]) {
    if (await hasRef(root, `refs/heads/${name}`)) return { ref: name, source: "default" };
  }
  return null;
}

// What the base menu's filter names, when it is a commit: a hash (full or short) or a rev like HEAD~3.
// `{ hash, short, subject }`, null for anything else. Text that could read as an option never reaches git.
export async function findCommit(root, text) {
  const rev = String(text ?? "").trim();
  if (!/^[A-Za-z0-9][\w./~^@{}-]*$/.test(rev)) return null;
  const r = await git(root, ["rev-parse", "--verify", "-q", `${rev}^{commit}`]);
  const hash = r.stdout.trim();
  if (r.code !== 0 || !/^[0-9a-f]{40,64}$/.test(hash)) return null;
  const log = await git(root, ["log", "-1", "--format=%h%x00%s", hash, "--"]);
  if (log.code !== 0) return null;
  const [short, subject = ""] = log.stdout.replace(/\n$/, "").split("\0");
  return { hash, short, subject };
}

// Local and origin/* branches, for the base menu.
export async function branches(root) {
  const r = await git(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes/origin"]);
  if (r.code !== 0) return [];
  return r.stdout.split("\n").map(s => s.trim())
    .filter(s => s && s !== "origin" && s !== "origin/HEAD");
}

// `diff --name-status -z -M` is `<status>\0<path>\0`, and `R<score>\0<old>\0<new>\0` for renames.
function parseNameStatus(out) {
  const t = out.split("\0");
  const files = [];
  for (let i = 0; i < t.length; i++) {
    const code = t[i];
    if (!code) continue;
    const kind = code[0];
    if (kind === "R" || kind === "C") {
      const [oldPath, path] = [t[i + 1], t[i + 2]];
      i += 2;
      if (path) files.push(kind === "R" ? { path, status: "R", oldPath } : { path, status: "A" });
    } else {
      const path = t[++i];
      if (path) files.push({ path, status: kind === "A" || kind === "D" ? kind : "M" });
    }
  }
  return files;
}

// `mergeBase` is what the view passes back to fileDiff as `against`: the merge-base commit in branch
// mode, "HEAD" for uncommitted, null when there are no commits (the empty tree).
export async function changedFiles(root, mode, base) {
  const hasHead = await hasRef(root, "HEAD");
  let against = null;
  if (hasHead && mode === "branch") {
    const mb = base ? await git(root, ["merge-base", "HEAD", base]) : null;
    against = mb && mb.code === 0 ? mb.stdout.trim() : "";
    if (!against) throw new Error(`No merge base with ${base}`);
  } else if (hasHead) {
    against = "HEAD";
  }
  const diff = await git(root, [LITERAL, "diff", "--name-status", "-z", "-M", ...DIFF_FLAGS, against ?? EMPTY_TREE, "--"]);
  if (diff.code !== 0) throw new Error(diff.stderr.trim() || "git diff failed");
  const files = parseNameStatus(diff.stdout);
  const seen = new Set(files.map(f => f.path));
  const others = await git(root, ["ls-files", "--others", "--exclude-standard", "-z"]);
  for (const path of others.stdout.split("\0")) {
    if (path && !seen.has(path)) files.push({ path, status: "A" });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const stat = await git(root, [LITERAL, "diff", "--numstat", "-z", "-M", ...DIFF_FLAGS, against ?? EMPTY_TREE, "--"]);
  const lines = sumNumstat(stat.stdout);
  // Untracked files count as all added; one git call each, so only the first UNTRACKED_STATS.
  const untracked = others.stdout.split("\0").filter(p => p && !seen.has(p)).slice(0, UNTRACKED_STATS);
  for (const r of await Promise.all(untracked.map(p => git(root, ["diff", "--no-index", "--numstat", "-z", ...DIFF_FLAGS, "--", "/dev/null", p])))) {
    const more = sumNumstat(r.stdout);
    lines.added += more.added; lines.removed += more.removed;
  }
  return { files, mergeBase: against, added: lines.added, removed: lines.removed };
}

const UNTRACKED_STATS = 200;

// Sums `git diff --numstat -z` output. Binary files ("-") count 0. A rename's two paths follow its
// counts as separate fields, and do not start with counts.
function sumNumstat(out) {
  let added = 0, removed = 0;
  for (const field of out.split("\0")) {
    const m = /^(\d+|-)\t(\d+|-)\t/.exec(field);
    if (!m) continue;
    added += m[1] === "-" ? 0 : Number(m[1]);
    removed += m[2] === "-" ? 0 : Number(m[2]);
  }
  return { added, removed };
}

// Full-context diff text of one file, for parseDiff.
export async function fileDiff(root, against, file) {
  if (file.status === "A" && !(await gitOk(root, [LITERAL, "ls-files", "--error-unmatch", "--", file.path]))) {
    // Untracked: git diff --no-index exits 1 when the files differ.
    const r = await git(root, ["diff", "--no-index", "-U99999", ...DIFF_FLAGS, "--", "/dev/null", file.path]);
    if (r.code > 1) throw new Error(r.stderr.trim() || "git diff failed");
    return r.stdout;
  }
  const paths = file.status === "R" && file.oldPath ? [file.oldPath, file.path] : [file.path];
  const r = await git(root, [LITERAL, "diff", "-U99999", "-M", ...DIFF_FLAGS, against ?? EMPTY_TREE, "--", ...paths]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "git diff failed");
  return r.stdout;
}
