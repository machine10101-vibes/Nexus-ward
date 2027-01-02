import { useSyncExternalStore } from "react";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import appCss from "../styles.css?url";
import { asset } from "@/lib/asset";

const APP_NAME = "Nexus Ward";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: APP_NAME },
      {
        name: "description",
        content: "Hold the planetary cores. A cinematic 3D tower defense across organic, mechanical, and hybrid worlds.",
      },
      { name: "theme-color", content: "#07080a" },
    ],
    links: [
      { rel: "icon", type: "image/png", sizes: "64x64", href: asset("/brand/ward-tab.png") },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: asset("/manifest.webmanifest") },
      { rel: "apple-touch-icon", href: asset("/__grok/icon-180.png?v=ward1") },
    ],
  }),
  component: () => (
    <html lang="en" className="antialiased" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="bg-bg text-fg font-sans">
        <PreviewHostBridge />
        <AuthProvider>
          <GameOutlet />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  ),
});

// Pages serves an empty shell. Hydrate that shell before mounting the router
// outlet so a cached game module cannot race the initial React render.
const subscribe = () => () => {};
const clientReady = () => true;
const serverRendersRoutes = () => import.meta.env.BASE_URL !== "./";

function GameOutlet() {
  const ready = useSyncExternalStore(subscribe, clientReady, serverRendersRoutes);
  return ready ? <Outlet /> : null;
}
