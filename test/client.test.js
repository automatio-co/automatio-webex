import assert from "node:assert/strict";
import { test } from "node:test";
import { call, describe, waitForTask } from "../docs/client.js";

const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });
const script = (...steps) => {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push({ url, init });
    const step = steps.shift();
    if (step instanceof Error) throw step;
    return step;
  };
  return { seen, fetchFn };
};
const sleep = async () => {};

test("the key goes to automatio.ai as a bearer token and redirects are refused", async () => {
  const { seen, fetchFn } = script(answer(200, { ok: true }));
  await call("k", "/me", undefined, fetchFn);
  assert.equal(seen[0].url, "https://automatio.ai/api/v1/me");
  assert.equal(seen[0].init.headers.authorization, "Bearer k");
  assert.equal(seen[0].init.redirect, "error");
});

test("a refusal shows the server's words and what to do", async () => {
  const { fetchFn } = script(answer(402, { error: "No credits.", remedy: { action: "Add credits." } }));
  await assert.rejects(call("k", "/me", undefined, fetchFn), { message: "No credits. Add credits.", status: 402 });
});

test("polling rides out a lost connection and a 429, then returns the ended task", async () => {
  const { fetchFn } = script(
    answer(200, { status: "running" }),
    new TypeError("offline"),
    answer(429, { error: "Slow down." }),
    answer(200, { status: "completed", result: "hi" })
  );
  const task = await waitForTask("k", "j", { fetchFn, sleep });
  assert.equal(task.result, "hi");
});

test("polling stops at once on a refused key, and after six failures in a row", async () => {
  const refused = script(answer(401, { error: "Bad key." }));
  await assert.rejects(waitForTask("k", "j", { fetchFn: refused.fetchFn, sleep }), { status: 401 });
  const down = script(...Array.from({ length: 10 }, () => answer(503, {})));
  await assert.rejects(waitForTask("k", "j", { fetchFn: down.fetchFn, sleep }), { status: 503 });
  assert.equal(down.seen.length, 6);
});

test("the status line says why a task ended", () => {
  assert.match(describe({ status: "awaiting_input" }), /question/);
  assert.equal(describe({ status: "completed", creditsSpent: 12.4 }), "Done. 12 credits.");
  assert.match(describe({ status: "completed", creditsSpent: 1, stoppedEarly: "credit_limit" }), /before it was done/);
});
