export const VERSION_RELOAD_STORAGE_KEY = "moushroom-version-reload-at";
export const VERSION_RELOAD_COOLDOWN_MS = 30_000;

export function isDatabaseVersionError(error) {
  if (!error) return false;
  if (error.name === "VersionError") return true;
  return /requested version .* is less than the existing version/i.test(String(error.message || ""));
}

export async function recoverFromVersionError({
  sessionStorage = globalThis.sessionStorage,
  serviceWorker = globalThis.navigator?.serviceWorker,
  caches = globalThis.caches,
  reload = () => globalThis.location?.reload(),
  now = Date.now,
} = {}) {
  const currentTime = now();
  try {
    const raw = sessionStorage?.getItem(VERSION_RELOAD_STORAGE_KEY);
    if (raw !== null && raw !== undefined && raw !== "") {
      const lastAttempt = Number(raw);
      if (Number.isFinite(lastAttempt) && currentTime - lastAttempt < VERSION_RELOAD_COOLDOWN_MS) {
        return false;
      }
    }
  } catch {
    // Ignore storage access errors and continue with recovery.
  }

  try {
    sessionStorage?.setItem(VERSION_RELOAD_STORAGE_KEY, String(currentTime));
  } catch {
    // Ignore storage write errors.
  }

  try {
    if (serviceWorker?.getRegistrations) {
      const registrations = await serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
  } catch {
    // Ignore service worker unregister errors so cache cleanup and reload still run.
  }

  try {
    if (caches?.keys) {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("moushroom-"))
          .map((key) => caches.delete(key)),
      );
    }
  } catch {
    // Ignore cache storage errors.
  }

  reload?.();
  return true;
}

export function registerServiceWorker({
  serviceWorker,
  baseUrl,
  reload,
  windowTarget,
  documentTarget,
} = {}) {
  if (!serviceWorker) return;

  const hadController = Boolean(serviceWorker.controller);
  let refreshing = false;
  let registration;

  serviceWorker.addEventListener?.("controllerchange", () => {
    if (hadController && !refreshing) {
      refreshing = true;
      reload?.();
    }
  });

  if (documentTarget?.addEventListener) {
    documentTarget.addEventListener("visibilitychange", () => {
      if (documentTarget.visibilityState === "visible") {
        registration?.update?.().catch(() => {});
      }
    });
  }

  const register = () => {
    serviceWorker
      .register(`${baseUrl}sw.js`, { updateViaCache: "none" })
      .then((reg) => { registration = reg; })
      .catch(() => {});
  };

  if (windowTarget?.addEventListener) {
    windowTarget.addEventListener("load", register, { once: true });
  } else {
    register();
  }
}
