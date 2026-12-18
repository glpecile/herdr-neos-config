// Stub of the "herdr" module. Real: exec, home, readTextFile, shared, setShared. Every other export that the
// type file declares throws "stub: <name>" (added by test/hooks.mjs); add real ones here as tests need them.
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { readFile } from "node:fs/promises";

export function exec(cmd, args = [], { cwd } = {}) {
  return new Promise(resolve => {
    execFile(cmd, args, { cwd, maxBuffer: 8 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      resolve({ code, stdout, stderr: err && typeof err.code !== "number" ? String(err.message) : stderr });
    });
  });
}

export const home = () => homedir();

export const readTextFile = path => readFile(path, "utf8").catch(() => null);

let store = new Map();
export const shared = key => store.get(key);
export const setShared = (key, value) => { store.set(key, value); };
export const __resetShared = () => { store = new Map(); };
