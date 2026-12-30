const BASE = "https://automatio.ai/api/v1";
const DONE = new Set(["completed", "failed", "cancelled", "awaiting_input"]);

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function call(key, path, body, fetchFn = fetch) {
  let response;
  try {
    response = await fetchFn(BASE + path, {
      method: body ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${key}`,
        ...(body && { "content-type": "application/json" }),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
    });
  } catch {
    throw new ApiError("Could not reach Automatio. Check your connection.", 0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const said = [data?.error, data?.remedy?.action]
      .filter((part) => typeof part === "string")
      .join(" ");
    throw new ApiError(said || `The call failed (${response.status}).`, response.status);
  }
  return data;
}

// Polls one task until it ends. A lost connection or a rate limit is retried, any other refusal is thrown.
export async function waitForTask(key, jobId, { fetchFn = fetch, sleep, signal, onTick } = {}) {
  const pause = sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let misses = 0;
  for (;;) {
    signal?.throwIfAborted();
    try {
      const task = await call(key, `/agent/${encodeURIComponent(jobId)}`, undefined, fetchFn);
      misses = 0;
      if (DONE.has(task.status)) {
        return task;
      }
      onTick?.(task);
    } catch (error) {
      const passing = error.status === 0 || error.status === 429 || error.status >= 500;
      misses += 1;
      if (!passing || misses > 5) {
        throw error;
      }
    }
    await pause(4000);
  }
}

export function describe(task) {
  if (task.status === "awaiting_input") {
    return "The agent has a question. Open the chat in Automatio to answer it.";
  }
  if (task.status === "failed") {
    return "The task failed.";
  }
  if (task.status === "cancelled") {
    return "The task was cancelled.";
  }
  const early = task.stoppedEarly ? " It stopped before it was done." : "";
  return `Done. ${Math.round(task.creditsSpent)} credits.${early}`;
}
