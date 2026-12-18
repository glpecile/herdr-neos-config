import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

const STUBS = {
  herdr: new URL("./stubs/herdr.mjs", import.meta.url).href,
  "gpui-kit": new URL("./stubs/gpui.mjs", import.meta.url).href,
  "gpui-base": new URL("./stubs/gpui.mjs", import.meta.url).href,
};
// Names a stub may be asked for come from the app's own type files, so every export a mod
// imports resolves; the ones the stub does not implement throw "stub: <name>" when called.
const APP = `${homedir()}/.config/herdr-app`;
const TYPES = {
  [STUBS.herdr]: `${APP}/herdr.d.ts`,
  [STUBS["gpui-kit"]]: new URL("../mods/air-neos/gpui-kit.d.ts", import.meta.url),
};

export async function resolve(specifier, context, next) {
  if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true };
  return next(specifier, context);
}

export async function load(url, context, next) {
  const result = await next(url, context);
  const types = TYPES[url];
  if (!types || !existsSync(types)) return result;
  const source = String(result.source);
  const defined = new Set([...source.matchAll(/^export (?:async )?(?:function|class|const|let) (\w+)/gm)].map(m => m[1]));
  const names = new Set();
  for (const m of readFileSync(types, "utf8").matchAll(/^\s*export (?:declare )?(?:function|class|const|let) (\w+)/gm)) {
    if (!defined.has(m[1])) names.add(m[1]);
  }
  const extra = [...names].map(n => `export const ${n} = (...a) => { throw new Error("stub: ${n}"); };`).join("\n");
  return { ...result, source: `${source}\n${extra}\n` };
}
