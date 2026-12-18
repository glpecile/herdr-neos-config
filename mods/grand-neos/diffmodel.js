// Pure diff model for the Review tab: parse `git diff -U99999` for one file into aligned
// side-by-side rows, word-diff changed lines, fold unchanged runs, find change blocks.

export const LARGE_DIFF = 5000;

const CHANGE_KINDS = new Set(["changed", "added", "removed"]);

export function parseDiff(text) {
  const lines = text.split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const rows = [];
  let inHunk = false;
  let oldN = 0;
  let newN = 0;
  let removed = [];
  let added = [];

  const flush = () => {
    const k = Math.min(removed.length, added.length);
    for (let i = 0; i < k; i++) {
      rows.push({ kind: "changed", old: removed[i], new: added[i], words: wordDiff(removed[i].text, added[i].text) });
    }
    for (let i = k; i < removed.length; i++) rows.push({ kind: "removed", old: removed[i], new: null });
    for (let i = k; i < added.length; i++) rows.push({ kind: "added", old: null, new: added[i] });
    removed = [];
    added = [];
  };

  for (const raw of lines) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!inHunk && (/^Binary files .* differ$/.test(line) || line === "GIT binary patch")) {
      return { binary: true, rows: [] };
    }
    // Inside a hunk every content line starts with " ", "-", "+" or "\", so "@@" is always a header.
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      flush();
      inHunk = true;
      oldN = Number(hunk[1]);
      newN = Number(hunk[2]);
      continue;
    }
    if (!inHunk) continue;
    const c = line[0];
    if (c === "\\") continue;
    if (c === "-") {
      removed.push({ n: oldN++, text: line.slice(1) });
    } else if (c === "+") {
      added.push({ n: newN++, text: line.slice(1) });
    } else {
      flush();
      const t = c === " " ? line.slice(1) : line;
      rows.push({ kind: "same", old: { n: oldN++, text: t }, new: { n: newN++, text: t } });
    }
  }
  flush();
  return { binary: false, rows };
}

function tokenize(s) {
  const out = [];
  const re = /[\p{L}\p{N}_$]+|\s+|[\s\S]/gu;
  let m;
  while ((m = re.exec(s))) out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}

function ranges(tokens, matched) {
  const out = [];
  tokens.forEach((t, i) => {
    if (matched[i]) return;
    const last = out[out.length - 1];
    if (last && last[1] === t.start) last[1] = t.end;
    else out.push([t.start, t.end]);
  });
  return out;
}

export const WORD_DIFF_CELLS = 250000;

export function wordDiff(a, b) {
  const ta = tokenize(a);
  const tb = tokenize(b);
  // Trim the shared prefix and suffix tokens: cheap, and it shrinks the LCS table.
  let p = 0;
  while (p < ta.length && p < tb.length && ta[p].text === tb[p].text) p++;
  let sa = ta.length;
  let sb = tb.length;
  while (sa > p && sb > p && ta[sa - 1].text === tb[sb - 1].text) { sa--; sb--; }
  const n = sa - p;
  const m = sb - p;
  const ma = new Array(ta.length).fill(true);
  const mb = new Array(tb.length).fill(true);
  for (let i = p; i < sa; i++) ma[i] = false;
  for (let j = p; j < sb; j++) mb[j] = false;
  if (n > 0 && m > 0 && n * m <= WORD_DIFF_CELLS) {
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * w + j] = ta[p + i].text === tb[p + j].text
          ? dp[(i + 1) * w + j + 1] + 1
          : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (ta[p + i].text === tb[p + j].text) { ma[p + i++] = true; mb[p + j++] = true; }
      else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++;
      else j++;
    }
  }
  // Above the cap the unmatched middle stays one range per side.
  return { old: ranges(ta, ma), new: ranges(tb, mb) };
}

export function foldRows(rows, expanded, context = 3) {
  if (!rows.some((r) => r.kind !== "same")) return rows.slice();
  const out = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].kind !== "same") { out.push(rows[i++]); continue; }
    const s = i;
    while (i < rows.length && rows[i].kind === "same") i++;
    const head = s === 0 ? 0 : context;
    const tail = i === rows.length ? 0 : context;
    const hidden = i - s - head - tail;
    const id = s + head;
    if (hidden <= 0 || expanded === "all" || expanded.has(id)) {
      for (let k = s; k < i; k++) out.push(rows[k]);
    } else {
      for (let k = s; k < id; k++) out.push(rows[k]);
      out.push({ kind: "fold", id, count: hidden });
      for (let k = id + hidden; k < i; k++) out.push(rows[k]);
    }
  }
  return out;
}

export function changeStarts(display) {
  const starts = [];
  let prev = false;
  display.forEach((r, i) => {
    if (r.kind === "comment" || r.kind === "draft") return; // review comments do not split a change
    const is = CHANGE_KINDS.has(r.kind);
    if (is && !prev) starts.push(i);
    prev = is;
  });
  return starts;
}
