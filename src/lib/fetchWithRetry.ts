/**
 * `fetch` with automatic retries and exponential backoff for transient
 * failures (#791), on the rules in ./retryPolicy (#900).
 *
 * A dropped connection, a 5xx, a 408 or a Horizon 429 rate limit is retried up
 * to three times, waiting 1s, 2s and 4s (less up to 20% jitter, so many clients
 * do not hit a recovering node in lockstep). A `Retry-After` header wins when
 * it asks for longer. Any other 4xx is returned at once: it answers the same
 * way every time, and retrying only delays the error the user needs to see.
 *
 * Only safe methods (GET, HEAD, OPTIONS) are retried unless the caller opts
 * in. Re-sending a POST could submit a settlement or create an expense twice,
 * so a write is never repeated behind the caller's back.
 *
 * The wrapper never toasts. A caller that wants to tell the user about a
 * failure that persisted through every retry passes `onGiveUp`; see
 * `warnPersistentFailure` for the shared wording.
 */

import { toast } from "sonner";
import {
  HttpStatusError,
  MAX_TRANSIENT_RETRIES,
  isTransientError,
  parseRetryAfter,
  retryDelayWithBackoff,
} from "./retryPolicy";

/** Fraction of each backoff delay that is randomised. */
export const FETCH_RETRY_JITTER = 0.2;

export interface FetchGiveUp {
  /** Attempts made, the first one included. */
  attempts: number;
  /** HTTP status of the last attempt, or null when it never got a response. */
  status: number | null;
}

export interface FetchRetryOptions {
  /** Retries after the first attempt. Defaults to 3, so four attempts in all. */
  maxRetries?: number;
  /** Delay before the first retry; each later one doubles it. Defaults to 1s. */
  baseDelayMs?: number;
  /** Cap for a single wait, `Retry-After` included. Defaults to 30s. */
  maxDelayMs?: number;
  /** Fraction (0–1) of each delay to randomise. Defaults to {@link FETCH_RETRY_JITTER}. */
  jitter?: number;
  /** Random source in [0, 1); injectable for tests. */
  random?: () => number;
  /** Waits between attempts; injectable for tests. Must reject when `signal` aborts. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Whether the device is online. Retrying offline cannot succeed. Defaults to `navigator.onLine`. */
  isOnline?: () => boolean;
  /** Called once when a transient failure persisted through every retry. */
  onGiveUp?: (failure: FetchGiveUp) => void;
  /** Retry non-idempotent methods (POST, PUT, PATCH, DELETE) too. Off by default. */
  retryUnsafeMethods?: boolean;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function defaultIsOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

function isAbort(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    ((error as { name?: unknown }).name === "AbortError")
  );
}

function abortError(signal?: AbortSignal): Error {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  const err = new Error("The operation was aborted.");
  err.name = "AbortError";
  return err;
}

/** setTimeout that rejects as soon as `signal` aborts, so a cancelled request stops waiting. */
function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError(signal));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== "undefined" && input instanceof Request) return input.method.toUpperCase();
  return "GET";
}

/**
 * `fetch`, retried while the failure is transient and the method is safe to
 * repeat. Resolves with the response of the last attempt, which is a non-ok
 * response when a transient status outlasted the retries (the caller handles
 * it exactly as it would a single failed response), and rejects with the last
 * network error when the request never got an answer.
 */
export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  options: FetchRetryOptions = {}
): Promise<Response> {
  const canRetry = options.retryUnsafeMethods === true || SAFE_METHODS.has(methodOf(input, init));
  const maxRetries = canRetry ? Math.max(0, Math.floor(options.maxRetries ?? MAX_TRANSIENT_RETRIES)) : 0;
  const isOnline = options.isOnline ?? defaultIsOnline;
  const sleep = options.sleep ?? abortableSleep;
  const signal = init?.signal ?? undefined;
  const backoff = (attempt: number, hint?: unknown) =>
    retryDelayWithBackoff(attempt, hint, {
      baseDelayMs: options.baseDelayMs,
      maxDelayMs: options.maxDelayMs,
      jitter: options.jitter ?? FETCH_RETRY_JITTER,
      random: options.random,
    });

  for (let attempt = 0; ; attempt++) {
    const retriesLeft = attempt < maxRetries && isOnline();

    let response: Response;
    try {
      response = await fetch(input, init);
    } catch (error) {
      // An abort is the caller's decision, and an error that is not a
      // network failure (a programming bug) would fail the same way again.
      if (isAbort(error) || !isTransientError(error)) throw error;
      if (!retriesLeft) {
        if (attempt > 0) options.onGiveUp?.({ attempts: attempt + 1, status: null });
        throw error;
      }
      await sleep(backoff(attempt, error), signal);
      continue;
    }

    if (response.ok || !isTransientError({ status: response.status })) return response;
    if (!retriesLeft) {
      if (attempt > 0) options.onGiveUp?.({ attempts: attempt + 1, status: response.status });
      return response;
    }

    const retryAfter = parseRetryAfter(response.headers.get("Retry-After"));
    // This response is being replaced; release its connection.
    response.body?.cancel().catch(() => undefined);
    await sleep(backoff(attempt, new HttpStatusError(response.status, undefined, retryAfter)), signal);
  }
}

const RETRIES_EXHAUSTED = "fetchRetriesExhausted";

/**
 * Mark an error as having already been retried at the fetch level, so a retry
 * layer above it (React Query's `queryRetry`) does not retry it again and
 * multiply the attempts.
 */
export function markRetriesExhausted<T>(error: T): T {
  if (typeof error === "object" && error !== null) {
    Object.defineProperty(error, RETRIES_EXHAUSTED, { value: true, enumerable: false });
  }
  return error;
}

/** Whether `fetchWithRetry` already spent every retry on this failure. */
export function isRetriesExhausted(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as Record<string, unknown>)[RETRIES_EXHAUSTED] === true
  );
}

/** One toast id per service, so repeated give-ups replace each other. */
export const PERSISTENT_FAILURE_TOAST_ID = {
  mergepay: "persistent-failure-mergepay",
  horizon: "persistent-failure-horizon",
} as const;

/**
 * Tell the user a request kept failing after every retry. A warning, not an
 * error: the cause is usually a blip on the other side, and trying again
 * shortly is the right next step.
 */
export function warnPersistentFailure(service: keyof typeof PERSISTENT_FAILURE_TOAST_ID, failure: FetchGiveUp): void {
  const name = service === "horizon" ? "the Stellar network" : "Mergepay";
  toast.warning(`Couldn't reach ${name}`, {
    id: PERSISTENT_FAILURE_TOAST_ID[service],
    description: `We tried ${failure.attempts} times without a response. Please check your connection and try again in a moment.`,
    duration: 8_000,
  });
}

/**
 * A read from Horizon's REST API, retried like any other transient failure.
 * Horizon's rate limit (429) and the occasional 5xx from a node mid-restart
 * are exactly the blips this heals; a persistent outage gets one warning.
 */
export function fetchHorizon(url: string, init?: RequestInit, options: FetchRetryOptions = {}): Promise<Response> {
  return fetchWithRetry(url, init, {
    onGiveUp: (failure) => warnPersistentFailure("horizon", failure),
    ...options,
  });
}
