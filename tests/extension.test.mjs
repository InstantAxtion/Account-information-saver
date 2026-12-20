import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function background() {
  let handler;
  const state = {};
  const calls = [];
  const event = { addListener() {} };
  const chrome = {
    tabs: { onUpdated: event, onRemoved: event },
    runtime: { onMessage: { addListener(fn) { handler = fn; } } },
    scripting: { executeScript: async options => calls.push(options) },
    storage: { session: {
      get: async key => ({ [key]: state[key] }),
      set: async value => Object.assign(state, value),
    } },
    action: { setBadgeText() {} },
  };
  const ctx = vm.createContext({ chrome, URL });
  vm.runInContext(readFileSync("extension/background.js", "utf8"), ctx);
  const send = (url, msg) => new Promise(resolve => handler(msg, { url, tab: {id: 1} }, resolve));
  return { ctx, calls, send, state };
}

test("automatic fill checks the sign-in host and the final document origin", async () => {
  const { ctx, calls } = background();
  for (const url of ["https://example.org/signin/", "http://signin.ebay.com/", "https://signin.ebay.com.example.org/"]) {
    await ctx.inject(1, url, "", "", true);
  }
  assert.equal(calls.length, 0);
  await ctx.inject(1, "https://signin.ebay.com/", "", "", true);
  assert.equal(calls.length, 1);
  ctx.location = new URL("https://example.org/");
  // No DOM access after navigation.
  calls[0].func(...calls[0].args);
});

test("save prompts stay on their origin and queued logins use session storage", async () => {
  const { send, state } = background();
  const url = "https://example.org/";
  await send(url, {type: "remember", partial: {email: "test@example.org"}});
  assert.equal((await send(url, {type: "recall"})).candidate.email, "test@example.org");
  assert.equal((await send("https://example.net/", {type: "recall"})).candidate, null);
  await send(url, {type: "saveLogin", email: "test@example.org", password: "fixture"});
  assert.equal(state.pending.length, 1);
});
