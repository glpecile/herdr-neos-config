// Change tree: FileChange[] -> folders and files, IntelliJ style. Pure, no host calls.

const cmp = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" });
const base = (p) => p.slice(p.lastIndexOf("/") + 1);

export function buildTree(files) {
  const root = { name: "", path: "", dirs: [], files: [] };
  for (const file of files) {
    const parts = file.path.split("/");
    parts.pop();
    let dir = root;
    for (const part of parts) {
      const path = dir.path ? `${dir.path}/${part}` : part;
      let next = dir.dirs.find((d) => d.path === path);
      if (!next) {
        next = { name: part, path, dirs: [], files: [] };
        dir.dirs.push(next);
      }
      dir = next;
    }
    dir.files.push(file);
  }
  const finish = (dir, isRoot) => {
    dir.dirs = dir.dirs.map((d) => finish(d, false));
    dir.dirs.sort((a, b) => cmp(a.name, b.name));
    dir.files.sort((a, b) => cmp(base(a.path), base(b.path)));
    if (!isRoot && dir.files.length === 0 && dir.dirs.length === 1) {
      const only = dir.dirs[0];
      return { name: `${dir.name}/${only.name}`, path: only.path, dirs: only.dirs, files: only.files };
    }
    return dir;
  };
  return finish(root, true);
}

function countFiles(dir) {
  return dir.files.length + dir.dirs.reduce((n, d) => n + countFiles(d), 0);
}

export function flattenTree(root, collapsed) {
  const rows = [];
  const walk = (dir, depth) => {
    for (const d of dir.dirs) {
      if (collapsed.has(d.path)) {
        rows.push({ depth, kind: "dir", path: d.path, label: d.name, count: countFiles(d) });
      } else {
        rows.push({ depth, kind: "dir", path: d.path, label: d.name });
        walk(d, depth + 1);
      }
    }
    for (const file of dir.files) {
      rows.push({ depth, kind: "file", path: file.path, label: base(file.path), status: file.status });
    }
  };
  walk(root, 0);
  return rows;
}

export function nextFile(rows, path, dir) {
  const paths = rows.filter((r) => r.kind === "file").map((r) => r.path);
  if (paths.length === 0) return null;
  const i = paths.indexOf(path);
  if (i < 0) return dir === 1 ? paths[0] : paths[paths.length - 1];
  return paths[i + dir] ?? null;
}
