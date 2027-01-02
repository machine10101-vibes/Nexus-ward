import { useGameStore } from "@/game/store";
import { asset } from "@/lib/asset";

// Keep play uninterrupted. A new release can take over only at the title.
export function watchReleases() {
  const url = new URL(location.href);
  const client = url.searchParams.get("client");
  const build = import.meta.env.VITE_WARD_BUILD;
  if (
    !build ||
    (client !== "android" &&
      client !== "windows" &&
      !matchMedia("(display-mode: standalone)").matches)
  )
    return;

  let stopped = false;
  let checking = false;
  const onTitle = () =>
    useGameStore.getState().screen === "title" && !document.hidden;
  const check = async () => {
    if (stopped || checking || !onTitle()) return;
    checking = true;
    try {
      const response = await fetch(asset("/build.json") + "?t=" + Date.now(), {
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) return;
      const latest = (await response.json()).build;
      if (
        stopped ||
        !onTitle() ||
        !/^[0-9a-f]{40}$/.test(latest) ||
        latest === build
      )
        return;
      const dest = new URL(location.href);
      // Prevent a loop if an edge cache still serves the previous HTML.
      if (dest.searchParams.get("release") === latest) return;
      dest.searchParams.set("release", latest);
      location.replace(dest.href);
    } catch {
      // A slow or offline check is retried on visibility change or the next tick.
    } finally {
      checking = false;
    }
  };
  const unsub = useGameStore.subscribe((s, prev) => {
    if (s.screen === "title" && prev.screen !== "title") void check();
  });
  const timer = window.setInterval(check, 90000);
  window.addEventListener("online", check);
  document.addEventListener("visibilitychange", check);
  void check();
  return () => {
    stopped = true;
    clearInterval(timer);
    unsub();
    window.removeEventListener("online", check);
    document.removeEventListener("visibilitychange", check);
  };
}
