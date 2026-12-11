// Parses `git log --format=%H%x1f%P%x1f%D%x1f%s%x1f%ct%x1f%an%x1e --decorate=full` output.
export function parseLog(text) {
  return text.split("\x1e").map((r) => r.replace(/^\n/, "")).filter(Boolean).map((r) => {
    const [hash, parents, decor, subject, time, author] = r.split("\x1f");
    return { hash, parents: parents ? parents.split(" ") : [], refs: parseRefs(decor), subject, time: Number(time) * 1000, author };
  });
}

// "HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1" as pills:
// { name, kind: "head" | "local" | "remote" | "tag", head }. Skips `<remote>/HEAD`.
export function parseRefs(decor) {
  const refs = [];
  for (const part of (decor ?? "").split(", ").filter(Boolean)) {
    if (part === "HEAD") refs.push({ name: "HEAD", kind: "head", head: true });
    else if (part.startsWith("HEAD -> refs/heads/")) refs.push({ name: part.slice(19), kind: "local", head: true });
    else if (part.startsWith("refs/heads/")) refs.push({ name: part.slice(11), kind: "local" });
    else if (part.startsWith("tag: refs/tags/")) refs.push({ name: part.slice(15), kind: "tag" });
    else if (part.startsWith("refs/remotes/") && !part.endsWith("/HEAD")) refs.push({ name: part.slice(13), kind: "remote" });
  }
  return refs.sort((a, b) => Number(Boolean(b.head)) - Number(Boolean(a.head)));
}

// Gives each commit its lane and the lines through its row.
// col: the commit's lane; ins: lanes that end in the commit from above;
// outs: lanes that leave the commit to its parents; pass: lanes that cross the row.
// ponytail: freed lanes are reused but never compacted, so a long history with many
// short branches can grow wide; shift lanes left when a gap opens if that gets ugly.
export function layout(commits) {
  let lanes = [], width = 1;
  for (const c of commits) {
    const top = lanes;
    let col = top.indexOf(c.hash);
    if (col < 0) col = top.indexOf(null) >= 0 ? top.indexOf(null) : top.length;
    const ins = [], pass = [];
    top.forEach((h, i) => { if (h === c.hash) ins.push(i); else if (h != null) pass.push(i); });
    const next = top.map((h) => (h === c.hash ? null : h));
    // The first parent stays in this lane; another parent joins its lane or takes a free one.
    const outs = c.parents.map((p, k) => {
      let j = k === 0 ? col : next.indexOf(p);
      if (j < 0) j = next.indexOf(null) >= 0 ? next.indexOf(null) : next.length;
      next[j] = p;
      return j;
    });
    while (next.length && next[next.length - 1] == null) next.pop();
    lanes = next;
    width = Math.max(width, top.length, next.length, col + 1);
    Object.assign(c, { col, ins, outs, pass });
  }
  return width;
}
