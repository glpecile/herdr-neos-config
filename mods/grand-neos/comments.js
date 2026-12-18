// Review comments: notes on diff lines, kept per worktree root in shared("review.comments")
// ({root: [comment]}), sent to the worktree's agent as one message. Pure helpers.
// A comment is {id, path, side: "old" | "new", n, n2?, text, code}: n..n2 are the line numbers on
// that side (n2 only for a range), code the first line's text when it was written (line numbers
// move as the agent edits).

const roots = (map) => (map && typeof map === "object" ? map : {});

export const commentsFor = (map, root) => (Array.isArray(roots(map)[root]) ? roots(map)[root] : []);

export const withComment = (map, root, comment) => ({ ...roots(map), [root]: [...commentsFor(map, root), comment] });

export const withoutComment = (map, root, id) => ({ ...roots(map), [root]: commentsFor(map, root).filter((c) => c.id !== id) });

export function clearComments(map, root) {
  const next = { ...roots(map) };
  delete next[root];
  return next;
}

// The line numbers a diff line shows: a side-by-side row has both, a unified line its side's.
function numbers(line) {
  const row = line.row ?? line;
  if (row.kind !== "same" && row.kind !== "changed" && row.kind !== "added" && row.kind !== "removed") return null;
  const side = line.row ? line.side : "both";
  return { old: side === "new" ? null : row.old?.n ?? null, new: side === "old" ? null : row.new?.n ?? null };
}

// A comment sits after the last line of its range.
const at = (nums, c) => (c.side === "old" ? nums.old : nums.new) === (c.n2 ?? c.n);

// The line number a diff line shows on `side`, or null.
export function sideNumber(line, side) {
  const nums = line ? numbers(line) : null;
  return nums ? nums[side] ?? null : null;
}

// The side a click on a line comments on: a unified line's own, else the new side if it has one.
export const lineSide = (line) => (line?.row && line.side === "old" ? "old" : (line?.row ?? line)?.new ? "new" : "old");

// Lines i..j (either order) as a range on `side` (null: the first line's side): its first and last
// line numbers there and the first line's text. Null when none of them has a number on that side.
export function selectRange(lines, i, j, side = null) {
  const [a, b] = i <= j ? [i, j] : [j, i];
  const s = side ?? lineSide(lines[i]);
  let n = null, n2 = null, code = "";
  for (let k = a; k <= b; k++) {
    const x = sideNumber(lines[k], s);
    if (x === null) continue;
    if (n === null) { n = x; code = (lines[k].row ?? lines[k])[s]?.text ?? ""; }
    n2 = x;
  }
  return n === null ? null : { side: s, n, n2: n2 !== n ? n2 : null, code };
}

// Whether a line is inside a range ({side, n, n2?}).
export function inRange(line, r) {
  if (!r) return false;
  const x = sideNumber(line, r.side);
  return x !== null && x >= r.n && x <= (r.n2 ?? r.n);
}

// The open file's comments as rows ({kind: "comment", comment}) after the line each is on, then
// the draft ({kind: "draft"}) if it is on that line. Lines folded away show none.
export function insertComments(lines, comments, draft, path) {
  const mine = comments.filter((c) => c.path === path);
  const drafting = draft && draft.path === path ? draft : null;
  if (!mine.length && !drafting) return lines;
  const out = [];
  for (const line of lines) {
    out.push(line);
    const nums = numbers(line);
    if (!nums) continue;
    for (const c of mine) if (at(nums, c)) out.push({ kind: "comment", comment: c });
    if (drafting && at(nums, drafting)) out.push({ kind: "draft" });
  }
  return out;
}

const byPlace = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.n - b.n || (a.side === b.side ? 0 : a.side === "old" ? -1 : 1));

// One message for the agent, by file and line.
export function commentsMessage(branch, comments) {
  const lines = [...comments].sort(byPlace).map((c) => {
    const code = c.code ? `\`${c.code}\`` : "";
    const where = c.side === "old" ? `old version${code ? `: ${code}` : ""}` : code;
    return `- ${c.path}:${c.n}${c.n2 ? `-${c.n2}` : ""}${where ? ` (${where})` : ""}: ${c.text}`;
  });
  return [`Review comments${branch ? ` (branch ${branch})` : ""}:`, ...lines].join("\n");
}

const inside = (cwd, root) => Boolean(cwd) && (cwd === root || cwd.startsWith(`${root}/`));

// The agent (AgentInfo) to send to: one whose terminal folder is inside the worktree root, in this space
// first; among those, the one in `target` (the folder of the agent that opened the tab).
export function agentFor(panes, agents, space, root, target) {
  const cwd = new Map(panes.map((p) => [p.pane, p.cwd]));
  const found = agents.filter((a) => inside(cwd.get(a.pane), root));
  const pool = found.some((a) => a.space === space) ? found.filter((a) => a.space === space) : found;
  return pool.find((a) => target && cwd.get(a.pane) === target) ?? pool[0] ?? null;
}
