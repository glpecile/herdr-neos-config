// Loaded with `node --import ./test/register.mjs`. Maps the bare modules a Herdr mod imports
// ("herdr", "gpui-kit", "gpui-base") to stubs, so pure modules can be unit-tested in Node.
import { register } from "node:module";
register("./hooks.mjs", import.meta.url);
