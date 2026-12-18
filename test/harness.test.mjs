import { test } from "node:test";
import assert from "node:assert/strict";
import { exec, shared, setShared, __resetShared } from "herdr";

test("exec runs a real program", async () => {
  const r = await exec("git", ["--version"]);
  assert.equal(r.code, 0);
  assert.ok(r.stdout.startsWith("git version"));
});

test("exec resolves on a non-zero exit", async () => {
  const r = await exec("false");
  assert.notEqual(r.code, 0);
});

test("shared and setShared round-trip", () => {
  __resetShared();
  assert.equal(shared("k"), undefined);
  setShared("k", { a: 1 });
  assert.deepEqual(shared("k"), { a: 1 });
});
