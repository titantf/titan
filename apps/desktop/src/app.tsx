import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { LegacyDlc } from "./components/legacy-dlc";
import type { PageId } from "./components/sidebar";
import { PAGES, Sidebar } from "./components/sidebar";
import { TitleBar } from "./components/title-bar";
import { UpdatePrompt } from "./components/update-prompt";
import { useFavoritesListener } from "./lib/favorites";
import { useLiveUpdates } from "./lib/live";
import {
	keys,
	useContent,
	useContentProgressListener,
	useEvent,
	useSettings,
} from "./lib/queries";
import { dismissSplash } from "./lib/splash";
import { call, errorCode, errorMessage } from "./lib/tauri";
import { useCaptionMode, useWindowChromeSync } from "./lib/window-chrome";
import { AccountPage } from "./pages/account";
import { ChatPage } from "./pages/chat";
import { ContentPage } from "./pages/content";
import { CustomPage } from "./pages/custom";
import { ServersPage } from "./pages/servers";
import { SettingsPage } from "./pages/settings";

function initialPage(): PageId {
	const hash = window.location.hash.slice(1);
	if (hash === "content") {
		return "downloads";
	}
	return PAGES.some((p) => p.id === hash) ? (hash as PageId) : "downloads";
}

/**
 * Updates outdated packs once per session when enabled in settings — as soon
 * as the server is reachable (an offline start retries on the next refetch).
 * Failures are toasted; they don't depend on the Downloads page being open.
 */
function useAutoUpdate() {
	const settings = useSettings();
	const content = useContent();
	const started = useRef<boolean>(false);
	useEffect(() => {
		if (
			started.current ||
			!(settings.data?.autoUpdateContent && content.data) ||
			content.data.offlineReason
		) {
			return;
		}
		started.current = true;
		const outdated = content.data.packs.filter((p) => p.status === "outdated");
		if (outdated.length === 0) {
			return;
		}
		(async () => {
			for (const pack of outdated) {
				try {
					// biome-ignore lint/performance/noAwaitInLoops: sequential by design
					await call("install_content_pack", { key: pack.key });
					toast.success(`${pack.name} updated`);
				} catch (error) {
					if (errorCode(error) !== "CANCELLED") {
						toast.error(`Couldn't update ${pack.name}: ${errorMessage(error)}`);
					}
				}
			}
			await content.refetch();
		})();
	}, [settings.data, content.data, content]);
}

export function App() {
	const [page, setPage] = useState<PageId>(initialPage);
	const caption = useCaptionMode();
	useWindowChromeSync();
	useContentProgressListener();
	useFavoritesListener();
	useLiveUpdates();
	useAutoUpdate();

	const go = useCallback((id: PageId) => {
		setPage(id);
		window.history.replaceState(null, "", `#${id}`);
	}, []);

	// The shell is on screen: the startup splash (index.html) fades out.
	useEffect(() => {
		dismissSplash();
	}, []);

	useEffect(() => {
		const onHash = () => setPage(initialPage());
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, []);

	const onAuthError = useCallback((code: string) => {
		toast.error(`Sign-in failed (${code})`);
	}, []);
	useEvent("auth://error", onAuthError);

	// Signing in or out changes everything account-bound (chat included).
	const client = useQueryClient();
	const onAuthChanged = useCallback(
		(signedIn: boolean) => {
			client.resetQueries({ queryKey: keys.notifications });
			client.resetQueries({ queryKey: keys.sessions });
			client.resetQueries({ queryKey: ["chat"] });
			client
				.fetchQuery({
					queryFn: () => call("get_account"),
					queryKey: keys.account,
					staleTime: 0,
				})
				.then((account) => {
					if (signedIn && account) {
						toast.success(`Signed in as ${account.user.name}`);
					}
				})
				.catch(() => undefined);
		},
		[client]
	);
	useEvent("auth://changed", onAuthChanged);

	return (
		<div
			className="bg-background text-foreground flex h-full flex-col"
			data-caption={caption}
		>
			<div className="flex min-h-0 flex-1">
				<Sidebar caption={caption} onNavigate={go} page={page} />
				<div
					className={cn(
						"flex min-w-0 flex-1 flex-col",
						caption === "native" && "pt-2"
					)}
				>
					{caption === "custom" ? <TitleBar /> : null}
					{caption === "overlay" ? (
						// macOS: the strip above the page moves the window, like
						// the title bar the overlay replaces.
						<div className="h-8 shrink-0" data-tauri-drag-region />
					) : null}
					<main className="@container flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
						<LegacyDlc />
						{page === "downloads" && <ContentPage />}
						{page === "custom" && <CustomPage />}
						{page === "servers" && <ServersPage />}
						{page === "chat" && <ChatPage />}
						{page === "account" && <AccountPage />}
						{page === "settings" && <SettingsPage />}
					</main>
				</div>
			</div>
			<UpdatePrompt />
		</div>
	);
}
