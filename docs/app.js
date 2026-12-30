import { call, describe, waitForTask } from "./client.js";

const $ = (id) => document.getElementById(id);
const KEY = "automatio.key";
const PENDING = "automatio.pending";
const CONVERSATION = "automatio.conversation";
let waiting;

const say = (text) => {
  $("state").textContent = text;
};

function show() {
  const connected = Boolean(localStorage.getItem(KEY));
  $("connect").hidden = connected;
  $("ask").hidden = !connected;
  $("follow-row").hidden = !localStorage.getItem(CONVERSATION);
}

function busy(on) {
  $("run").disabled = on;
  $("stop-waiting").hidden = !on;
}

function disconnect(message) {
  waiting?.abort();
  for (const name of [KEY, PENDING, CONVERSATION]) {
    localStorage.removeItem(name);
  }
  $("answer").hidden = true;
  $("answer-text").textContent = "";
  busy(false);
  show();
  say(message);
}

function failed(error) {
  if (error.status === 401) {
    disconnect("Automatio refused the key. Paste a valid one.");
    return;
  }
  say(error.message);
}

async function follow(jobId) {
  const key = localStorage.getItem(KEY);
  const mine = new AbortController();
  waiting = mine;
  busy(true);
  const started = Date.now();
  say("The agent is working. This can take a few minutes.");
  try {
    const task = await waitForTask(key, jobId, {
      signal: mine.signal,
      onTick: () => say(`The agent is working, ${Math.round((Date.now() - started) / 1000)} s.`),
    });
    if (mine.signal.aborted) {
      return;
    }
    localStorage.removeItem(PENDING);
    say(describe(task));
    if (task.result) {
      $("answer-text").textContent = task.result;
      $("answer").hidden = false;
    }
  } catch (error) {
    if (!mine.signal.aborted) {
      failed(error);
    }
  } finally {
    if (waiting === mine) {
      busy(false);
      show();
    }
  }
}

$("connect-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const key = $("key").value.trim();
  say("Checking the key.");
  try {
    await call(key, "/me");
    localStorage.setItem(KEY, key);
    $("key").value = "";
    say("Connected.");
    show();
  } catch (error) {
    say(error.message);
  }
});

$("ask-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const goal = $("goal").value.trim();
  if (!goal) {
    return;
  }
  busy(true);
  $("answer").hidden = true;
  say("Starting.");
  const previous = localStorage.getItem(CONVERSATION);
  try {
    const task = await call(localStorage.getItem(KEY), "/agent", {
      goal,
      idempotencyKey: crypto.randomUUID(),
      ...(previous && $("follow").checked && { conversationId: previous }),
    });
    localStorage.setItem(PENDING, task.jobId);
    if (task.conversationId) {
      localStorage.setItem(CONVERSATION, task.conversationId);
    }
    await follow(task.jobId);
  } catch (error) {
    busy(false);
    failed(error);
  }
});

$("stop-waiting").addEventListener("click", () => {
  waiting?.abort();
  localStorage.removeItem(PENDING);
  busy(false);
  say("Stopped waiting. The task goes on in your Automatio account.");
});

$("disconnect").addEventListener("click", () => disconnect("Disconnected. The key was removed from this device."));

$("copy").addEventListener("click", async () => {
  const text = $("answer-text").textContent;
  try {
    await navigator.clipboard.writeText(text);
    say("Copied.");
  } catch {
    getSelection().selectAllChildren($("answer-text"));
    say("Press Ctrl+C or Cmd+C to copy the selected answer.");
  }
});

const setTheme = (theme) => {
  document.documentElement.dataset.theme = String(theme).toLowerCase() === "dark" ? "dark" : "light";
};

// Outside Webex the SDK never gets ready; the page works without it.
if (window.Webex?.Application) {
  const webex = new window.Webex.Application();
  webex.onReady().then(() => {
    setTheme(webex.theme);
    webex.on("application:themeChanged", setTheme);
  }, () => {});
}

show();
const pending = localStorage.getItem(PENDING);
if (pending && localStorage.getItem(KEY)) {
  follow(pending);
}
