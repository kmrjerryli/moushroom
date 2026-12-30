import test from "node:test";
import assert from "node:assert/strict";
import {
  VERSION_RELOAD_COOLDOWN_MS,
  VERSION_RELOAD_STORAGE_KEY,
  isDatabaseVersionError,
  recoverFromVersionError,
  registerServiceWorker,
} from "../src/recovery.js";

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    dump: () => Object.fromEntries(data),
  };
}

function createEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, handler, options) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ handler, once: Boolean(options?.once) });
    },
    dispatch(type) {
      const list = listeners.get(type) || [];
      listeners.set(
        type,
        list.filter((entry) => !entry.once),
      );
      for (const entry of list) entry.handler();
    },
  };
}

test("isDatabaseVersionError detects VersionError names and messages", () => {
  const domError = new DOMException("The requested version (2) is less than the existing version (3).", "VersionError");
  assert.equal(isDatabaseVersionError(domError), true);
  assert.equal(isDatabaseVersionError({ name: "VersionError", message: "mismatch" }), true);
  assert.equal(
    isDatabaseVersionError(new Error("The requested version (2) is less than the existing version (3).")),
    true,
  );
  assert.equal(isDatabaseVersionError(new Error("Quota exceeded")), false);
  assert.equal(isDatabaseVersionError(null), false);
  assert.equal(isDatabaseVersionError(undefined), false);
});

test("recoverFromVersionError unregisters workers, clears only moushroom-* caches, records cooldown, and reloads", async () => {
  const sessionStorage = createMemoryStorage();
  let unregistered = 0;
  const serviceWorker = {
    getRegistrations: async () => [
      { unregister: async () => { unregistered += 1; } },
      { unregister: async () => { unregistered += 1; } },
    ],
  };
  const deletedCaches = [];
  const caches = {
    keys: async () => ["moushroom-shell-old", "moushroom-shell-new", "other-app-cache"],
    delete: async (key) => {
      deletedCaches.push(key);
      return true;
    },
  };
  let reloads = 0;

  const didReload = await recoverFromVersionError({
    sessionStorage,
    serviceWorker,
    caches,
    reload: () => { reloads += 1; },
    now: () => 100_000,
  });

  assert.equal(didReload, true);
  assert.equal(unregistered, 2);
  assert.deepEqual(deletedCaches, ["moushroom-shell-old", "moushroom-shell-new"]);
  assert.equal(sessionStorage.getItem(VERSION_RELOAD_STORAGE_KEY), "100000");
  assert.equal(reloads, 1);
});

test("recoverFromVersionError respects cooldown window and retries after expiry", async () => {
  const sessionStorage = createMemoryStorage();
  let reloads = 0;
  let unregistered = 0;
  const serviceWorker = {
    getRegistrations: async () => [{ unregister: async () => { unregistered += 1; } }],
  };
  const caches = {
    keys: async () => ["moushroom-shell-v1"],
    delete: async () => true,
  };
  const reload = () => { reloads += 1; };

  const first = await recoverFromVersionError({
    sessionStorage,
    serviceWorker,
    caches,
    reload,
    now: () => 1_000,
  });
  assert.equal(first, true);
  assert.equal(reloads, 1);
  assert.equal(unregistered, 1);

  const withinCooldown = await recoverFromVersionError({
    sessionStorage,
    serviceWorker,
    caches,
    reload,
    now: () => 1_000 + VERSION_RELOAD_COOLDOWN_MS - 1,
  });
  assert.equal(withinCooldown, false);
  assert.equal(reloads, 1);
  assert.equal(unregistered, 1);

  const afterCooldown = await recoverFromVersionError({
    sessionStorage,
    serviceWorker,
    caches,
    reload,
    now: () => 1_000 + VERSION_RELOAD_COOLDOWN_MS,
  });
  assert.equal(afterCooldown, true);
  assert.equal(reloads, 2);
  assert.equal(unregistered, 2);
});

test("registerServiceWorker skips reload on first install controllerchange", () => {
  const swEvents = createEventTarget();
  const winEvents = createEventTarget();
  const registerCalls = [];
  let reloads = 0;

  registerServiceWorker({
    serviceWorker: {
      controller: null,
      addEventListener: swEvents.addEventListener,
      register: async (url, options) => {
        registerCalls.push({ url, options });
      },
    },
    baseUrl: "./",
    reload: () => { reloads += 1; },
    windowTarget: winEvents,
  });

  swEvents.dispatch("controllerchange");
  assert.equal(reloads, 0);
  assert.equal(registerCalls.length, 0);

  winEvents.dispatch("load");
  assert.deepEqual(registerCalls, [{ url: "./sw.js", options: { updateViaCache: "none" } }]);
});

test("registerServiceWorker reloads once on controllerchange when already controlled", () => {
  const swEvents = createEventTarget();
  const winEvents = createEventTarget();
  const registerCalls = [];
  let reloads = 0;

  registerServiceWorker({
    serviceWorker: {
      controller: { scriptURL: "https://example.com/sw.js" },
      addEventListener: swEvents.addEventListener,
      register: async (url, options) => {
        registerCalls.push({ url, options });
      },
    },
    baseUrl: "/moushroom/",
    reload: () => { reloads += 1; },
    windowTarget: winEvents,
  });

  swEvents.dispatch("controllerchange");
  swEvents.dispatch("controllerchange");
  assert.equal(reloads, 1);

  winEvents.dispatch("load");
  assert.deepEqual(registerCalls, [{ url: "/moushroom/sw.js", options: { updateViaCache: "none" } }]);
});

test("registerServiceWorker checks for updates when tab becomes visible", async () => {
  const swEvents = createEventTarget();
  const winEvents = createEventTarget();
  const docEvents = createEventTarget();
  docEvents.visibilityState = "hidden";
  let updateCalls = 0;

  registerServiceWorker({
    serviceWorker: {
      controller: null,
      addEventListener: swEvents.addEventListener,
      register: async () => ({
        update: async () => { updateCalls += 1; },
      }),
    },
    baseUrl: "./",
    reload: () => {},
    windowTarget: winEvents,
    documentTarget: docEvents,
  });

  winEvents.dispatch("load");
  await Promise.resolve();

  docEvents.dispatch("visibilitychange");
  assert.equal(updateCalls, 0);

  docEvents.visibilityState = "visible";
  docEvents.dispatch("visibilitychange");
  assert.equal(updateCalls, 1);
});
