import { Toaster } from "@hype/ui/components/sonner";
import { TooltipProvider } from "@hype/ui/components/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import {
	blockNativeMenu,
	ContextMenuProvider,
} from "./components/context-menu";
import { ErrorBoundary, reportClientError } from "./components/error-boundary";
import { SeasonParticles } from "./components/season-particles";
import { TitleTooltips } from "./components/title-tooltips";
import { startOthersFlair } from "./lib/others-flair";
import { initTheme, useTheme } from "./lib/theme";
import { startViewRestore } from "./lib/view-restore";
import { installLauncherPlatform } from "./site/platform";
import "./index.css";

const queryClient = new QueryClient({
	defaultOptions: {
		// The launcher itself decides what works offline (#1380): without this
		// the library holds every call back while the PC has no network.
		mutations: { networkMode: "always" },
		queries: {
			networkMode: "always",
			refetchOnWindowFocus: false,
			retry: 1,
			staleTime: 15_000,
		},
	},
});

function ThemedToaster() {
	const { resolvedTheme } = useTheme();
	return <Toaster position="bottom-right" theme={resolvedTheme} />;
}

// First thing: no native right-click menu, ever (components/context-menu.tsx).
blockNativeMenu();
initTheme();
startOthersFlair();
// Before anything renders: the website's parts are on every page (#1604).
installLauncherPlatform();
// The window was rebuilt from the tray (#1101): open where it was.
startViewRestore();
// Errors outside React rendering (event handlers, async work).
window.addEventListener("error", (event) => reportClientError(event.error));
window.addEventListener("unhandledrejection", (event) =>
	reportClientError(event.reason)
);
const root = document.querySelector("#root");
if (root) {
	createRoot(root).render(
		<StrictMode>
			<ErrorBoundary>
				<QueryClientProvider client={queryClient}>
					<TooltipProvider>
						<ContextMenuProvider>
							<App />
						</ContextMenuProvider>
						<SeasonParticles />
						<ThemedToaster />
						<TitleTooltips />
					</TooltipProvider>
				</QueryClientProvider>
			</ErrorBoundary>
		</StrictMode>
	);
}
