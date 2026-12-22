import { describe, it, afterEach } from "node:test";
import assert from "node:assert";
import {
  fetchWithRetry,
  isRetriesExhausted,
  markRetriesExhausted,
  type FetchGiveUp,
} from "../fetchWithRetry";

const originalFetch = globalThis.fetch;
const ok = () => new Response("{}", { status: 200 });
const status = (code: number, headers?: Record<string, string>) => new Response("{}", { status: code, headers });
const networkDown = () => new TypeError("Failed to fetch");

/** Stub fetch with one outcome per call (the last one repeats), and record calls. */
function stubFetch(outcomes: Array<() => Response | Error>) {
  const calls: Array<{ url: string; method: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET" });
    const outcome = outcomes[Math.min(calls.length - 1, outcomes.length - 1)]();
    if (outcome instanceof Error) throw outcome;
    return outcome;
  }) as typeof fetch;
  return calls;
}

/** Options that record each backoff instead of waiting it out. */
function recorder(extra: Record<string, unknown> = {}) {
  const delays: number[] = [];
  const gaveUp: FetchGiveUp[] = [];
  return {
    delays,
    gaveUp,
    options: {
      sleep: async (ms: number) => {
        delays.push(ms);
      },
      random: () => 0, // no jitter: exact delays
      isOnline: () => true,
      onGiveUp: (failure: FetchGiveUp) => gaveUp.push(failure),
      ...extra,
    },
  };
}

describe("fetchWithRetry (#791)", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns a first-time success without retrying", async () => {
    const calls = stubFetch([ok]);
    const r = recorder();
    const res = await fetchWithRetry("https://horizon.test/accounts/G1", undefined, r.options);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(r.delays, []);
  });

  it("retries a dropped connection with exponential backoff until it succeeds", async () => {
    const calls = stubFetch([networkDown, networkDown, ok]);
    const r = recorder();
    const res = await fetchWithRetry("https://horizon.test/accounts/G1", undefined, r.options);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(calls.length, 3);
    assert.deepStrictEqual(r.delays, [1000, 2000]);
    assert.deepStrictEqual(r.gaveUp, []);
  });

  it("retries a persistent 5xx three times, then returns the last response and gives up once", async () => {
    const calls = stubFetch([() => status(503)]);
    const r = recorder();
    const res = await fetchWithRetry("/api/groups", undefined, r.options);
    assert.strictEqual(res.status, 503);
    assert.strictEqual(calls.length, 4, "one attempt plus three retries");
    assert.deepStrictEqual(r.delays, [1000, 2000, 4000]);
    assert.deepStrictEqual(r.gaveUp, [{ attempts: 4, status: 503 }]);
  });

  it("rethrows a network failure that outlasts every retry", async () => {
    const calls = stubFetch([networkDown]);
    const r = recorder();
    await assert.rejects(fetchWithRetry("/api/groups", undefined, r.options), /Failed to fetch/);
    assert.strictEqual(calls.length, 4);
    assert.deepStrictEqual(r.gaveUp, [{ attempts: 4, status: null }]);
  });

  for (const code of [400, 401, 403, 404, 409, 422]) {
    it(`returns a ${code} at once, without retrying`, async () => {
      const calls = stubFetch([() => status(code)]);
      const r = recorder();
      const res = await fetchWithRetry("/api/groups", undefined, r.options);
      assert.strictEqual(res.status, code);
      assert.strictEqual(calls.length, 1);
      assert.deepStrictEqual(r.delays, []);
      assert.deepStrictEqual(r.gaveUp, []);
    });
  }

  it("retries 408 and 429, and honours a longer Retry-After", async () => {
    let calls = stubFetch([() => status(408), ok]);
    let r = recorder();
    assert.strictEqual((await fetchWithRetry("/api/groups", undefined, r.options)).status, 200);
    assert.strictEqual(calls.length, 2);

    calls = stubFetch([() => status(429, { "Retry-After": "5" }), ok]);
    r = recorder();
    assert.strictEqual((await fetchWithRetry("https://horizon.test/accounts/G1", undefined, r.options)).status, 200);
    assert.deepStrictEqual(r.delays, [5000], "Horizon asked for 5s, longer than the 1s backoff");
  });

  it("caps each wait at maxDelayMs", async () => {
    stubFetch([() => status(429, { "Retry-After": "120" }), ok]);
    const r = recorder({ maxDelayMs: 30_000 });
    await fetchWithRetry("/api/groups", undefined, r.options);
    assert.deepStrictEqual(r.delays, [30_000]);
  });

  it("never repeats a write unless the caller opts in", async () => {
    let calls = stubFetch([() => status(503)]);
    let r = recorder();
    const res = await fetchWithRetry("/api/settlements", { method: "POST", body: "{}" }, r.options);
    assert.strictEqual(res.status, 503);
    assert.strictEqual(calls.length, 1, "a POST that may have reached the server is not re-sent");
    assert.deepStrictEqual(r.gaveUp, [], "nothing was retried, so nothing was given up on");

    calls = stubFetch([() => status(503), ok]);
    r = recorder({ retryUnsafeMethods: true });
    assert.strictEqual((await fetchWithRetry("/api/idempotent", { method: "PUT" }, r.options)).status, 200);
    assert.strictEqual(calls.length, 2);
  });

  it("does not retry while offline", async () => {
    const calls = stubFetch([networkDown]);
    const r = recorder({ isOnline: () => false });
    await assert.rejects(fetchWithRetry("/api/groups", undefined, r.options));
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(r.gaveUp, []);
  });

  it("does not retry an abort or a programming error", async () => {
    const aborted = Object.assign(new Error("aborted"), { name: "AbortError" });
    let calls = stubFetch([() => aborted]);
    await assert.rejects(fetchWithRetry("/api/groups", undefined, recorder().options), /aborted/);
    assert.strictEqual(calls.length, 1);

    calls = stubFetch([() => new TypeError("Cannot read properties of undefined (reading 'x')")]);
    await assert.rejects(fetchWithRetry("/api/groups", undefined, recorder().options), /Cannot read/);
    assert.strictEqual(calls.length, 1);
  });

  it("stops waiting and stops retrying when the caller aborts mid-backoff", async () => {
    const calls = stubFetch([() => status(503)]);
    const controller = new AbortController();
    const pending = fetchWithRetry("/api/groups", { signal: controller.signal }, { isOnline: () => true, baseDelayMs: 60_000 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await assert.rejects(pending, (error: Error) => error.name === "AbortError");
    assert.strictEqual(calls.length, 1);
  });

  it("only ever shortens a delay with jitter", async () => {
    stubFetch([() => status(503)]);
    const r = recorder({ random: () => 1, jitter: 0.2 });
    await fetchWithRetry("/api/groups", undefined, r.options);
    assert.deepStrictEqual(r.delays, [800, 1600, 3200]);
  });
});

describe("markRetriesExhausted (#791)", () => {
  it("marks an error without changing what it says", () => {
    const err = markRetriesExhausted(new Error("boom"));
    assert.strictEqual(isRetriesExhausted(err), true);
    assert.strictEqual(err.message, "boom");
    assert.deepStrictEqual(Object.keys(err), [], "the mark is not enumerable, so it never reaches logs or JSON");
    assert.strictEqual(isRetriesExhausted(new Error("boom")), false);
    assert.strictEqual(isRetriesExhausted(null), false);
  });
});
