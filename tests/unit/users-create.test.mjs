import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough, Writable } from "node:stream";
import { spawnSync } from "node:child_process";
import { terminalPrompt } from "../../scripts/users-create.mjs";

test("hidden terminal input never echoes password and restores normal input", async () => {
  const input = new PassThrough();
  input.isTTY = true; input.setRawMode = () => {};
  let output = "";
  const sink = new Writable({ write(chunk, _encoding, done) { output += chunk.toString(); done(); } });
  sink.isTTY = true;
  const prompt = terminalPrompt(input, sink);
  try {
    const secret = prompt.ask("Password: ", true);
    input.write("synthetic-secret-12345\r");
    assert.equal(await secret, "synthetic-secret-12345");
    assert.equal(output.includes("synthetic-secret-12345"), false);
    const visible = prompt.ask("Role: ");
    input.write("barista\r");
    assert.equal(await visible, "barista");
    assert.equal(output.includes("barista"), true);
    assert.equal(output.includes("synthetic-secret-12345"), false);
  } finally { prompt.close(); input.end(); }
});

for (const interruption of ["SIGINT", "EOF"]) test(interruption + " cancels hidden input so the CLI can close its connection", async () => {
  const input = new PassThrough();
  input.isTTY = true; input.setRawMode = () => {};
  let output = "";
  const sink = new Writable({ write(chunk, _encoding, done) { output += chunk; done(); } });
  const prompt = terminalPrompt(input, sink);
  let timer;
  try {
    const pending = prompt.ask("Password: ", true);
    input.write("synthetic-secret");
    if (interruption === "SIGINT") input.write("\u0003"); else input.end();
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error("QUESTION_STILL_PENDING")), 100); });
    await assert.rejects(Promise.race([pending, timeout]), /CANCELLED/);
    assert.equal(output.includes("synthetic-secret"), false);
  } finally { clearTimeout(timer); prompt.close(); input.destroy(); }
});

test("CLI refuses piped input without printing any supplied secrets", () => {
  const childEnv = { ...process.env, SUPABASE_SECRET_KEY: "sb_" + "secret_should_never_be_printed" };
  delete childEnv.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ["scripts/users-create.mjs"], {
    encoding: "utf8", input: "synthetic-secret-12345\n",
    env: childEnv,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /terminal interaktif/);
  assert.equal((result.stdout + result.stderr).includes("synthetic-secret"), false);
  assert.equal((result.stdout + result.stderr).includes("sb_" + "secret_should"), false);
});
