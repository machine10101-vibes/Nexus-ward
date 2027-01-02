import { useGameStore } from "@/game/store";
import { asset } from "@/lib/asset";

// A publish can briefly expose a new manifest alongside old HTML or missing
// chunks. Warm the browser cache and check the entire bootstrap before leaving
// the working session. The manifest never supplies a navigation URL.
export async function prepareRelease(
  dest: URL,
  files: Record<string, string>,
  signal: AbortSignal,
) {
  const paths = Object.keys(files);
  if (!paths.includes("index.html") || !paths.some(p => p.endsWith(".js")) ||
      paths.length > 128 || paths.some(p =>
        (p !== "index.html" && !/^assets\/[\w.-]+\.(js|css)$/.test(p)) ||
        !/^sha256-[A-Za-z0-9+/]{43}=$/.test(files[p])))
    throw Error("Incomplete release");

  await Promise.all(paths.map(async path => {
    const shell = path === "index.html";
    const res = await fetch(shell ? dest.href : asset("/" + path), {
      signal, integrity: files[path], redirect: "error",
      cache: shell ? "no-cache" : "default",
    });
    if (!res.ok) throw Error("Release is still publishing");
    await res.arrayBuffer();
  }));
}

export function watchReleases(report: (status: string) => void) {
  const client = new URL(location.href).searchParams.get("client");
  const build = import.meta.env.VITE_WARD_BUILD;
  const run = Number(import.meta.env.VITE_WARD_RUN || 0);
  if (client !== "android" && client !== "windows" &&
      !matchMedia("(display-mode: standalone)").matches) return;
  if (!build || build === "local") {
    report("Local preview");
    return;
  }

  let pending: AbortController | undefined;
  let stopped = false;
  const active = () => !stopped && !document.hidden &&
    useGameStore.getState().screen === "title";

  const check = async () => {
    if (pending || !active()) return;
    const controller = new AbortController();
    pending = controller;
    const timeout = window.setTimeout(() => controller.abort(), 45000);
    try {
      report("Checking game version…");
      const response = await fetch(asset("/build.json") + "?t=" + Date.now(), {
        cache: "no-store", signal: controller.signal, redirect: "error",
      });
      if (!response.ok) throw Error("Unavailable");
      const latest = await response.json();
      if (!active()) return;
      if (latest.build === build) return report("Game up to date");
      if (!/^[0-9a-f]{40}$/.test(latest.build) ||
          !Number.isSafeInteger(latest.run) || latest.run <= run)
        throw Error("Stale or invalid release");
      const dest = new URL(location.href);
      // Allow a delayed retry if a stale HTML response won the navigation race.
      const now = Date.now();
      if (dest.searchParams.get("release") === latest.build &&
          now - Number(dest.searchParams.get("checked")) < 90000)
        throw Error("Waiting for updated page");
      dest.searchParams.set("release", latest.build);
      dest.searchParams.set("checked", String(now));
      report("Downloading update…");
      await prepareRelease(dest, latest.files, controller.signal);
      if (active() && !controller.signal.aborted) location.replace(dest.href);
    } catch {
      controller.abort();
      if (active()) report("Update check will retry");
    } finally {
      window.clearTimeout(timeout);
      pending = undefined;
    }
  };
  const timer = window.setInterval(check, 90000);
  window.addEventListener("online", check);
  document.addEventListener("visibilitychange", check);
  void check();
  return () => {
    stopped = true;
    pending?.abort();
    window.clearInterval(timer);
    window.removeEventListener("online", check);
    document.removeEventListener("visibilitychange", check);
  };
}
