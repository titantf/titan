import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { AgeQuestion } from "./components/age-question";
import { BanScreen } from "./components/ban-screen";
import { ConnectionBanner } from "./components/connection-banner";
import { InstallProvider } from "./components/install-provider";
import { LegacyDlc } from "./components/legacy-dlc";
import { NewSettingsSync } from "./components/new-setting";
import { OthersFlairStyle } from "./components/others-flair-style";
import { PlayerCardLayer } from "./components/player-card-layer";
import type { PageId } from "./components/sidebar";
import { isPage, Sidebar } from "./components/sidebar";
import { SiteConnect } from "./components/site-connect";
import { TitleBar } from "./components/title-bar";
import { UpdatePrompt } from "./components/update-prompt";
import {
	AccountPage,
	ChatPage,
	ContentPage,
	CustomPage,
	FeedPage,
	HudsPage,
	loadLateParts,
	loadPage,
	ModWindow,
	SettingsPage,
	SitePage,
	SoundWindow,
} from "./late-parts";
import { useAccountFlair } from "./lib/account-flair";
import { useAccountSettings } from "./lib/account-settings";
import { useQuietPage } from "./lib/activity";
import { needsAge } from "./lib/age";
import { banOf } from "./lib/ban";
import { useBanWatch } from "./lib/ban-watch";
import { failedMessages } from "./lib/chat-store";
import { useConnection, useConnectionWatch } from "./lib/connection";
import { useFavoritesListener } from "./lib/favorites";
import { useFolderLists } from "./lib/folder-lists";
import { useGameRunWatch } from "./lib/game-run";
import { useLiveUpdates } from "./lib/live";
import { pushPage, startHistory } from "./lib/nav-history";
import {
	setCustomising,
	useCustomising,
	useNavLayoutSync,
} from "./lib/nav-layout-store";
import { useNoticePage } from "./lib/notices";
import {
	keys,
	useAccount,
	useContentProgressListener,
	useEvent,
} from "./lib/queries";
import { signInErrorText } from "./lib/sign-in-error";
import { useSearchKey } from "./lib/site-search";
import { useSiteTheme } from "./lib/site-theme";
import { dismissSplash } from "./lib/splash";
import { call, errorMessage } from "./lib/tauri";
import { useTwoStepWatch } from "./lib/two-step-watch";
import type { CaptionMode } from "./lib/types";
import { useCaptionMode, useWindowChromeSync } from "./lib/window-chrome";
import { HomePage } from "./pages/home";

// On for minutes a day (#1973): its own chunk, read only then.
const StormBar = lazy(() =>
	import("./components/storm-bar").then((m) => ({ default: m.StormBar }))
);

// The website's bars of a party, the queue and "Challenge now" (#2202).
const PartyBars = lazy(() =>
	import("./components/party-bars").then((m) => ({ default: m.PartyBars }))
);

/**
 * What the address shows: a page, one download (`downloads/<key>`), the HUD
 * builder (`huds/builder`), a private chat (`chat/messages/<steamId>`) or a
 * titan.tf page (`site/u/<steamId>`).
 */
interface Place {
	item: string | null;
	page: PageId;
}

const WITH_ITEM: ReadonlySet<PageId> = new Set([
	"chat",
	"downloads",
	"huds",
	"site",
]);

function placeOf(hash: string): Place | null {
	const [head = "", ...rest] = hash.split("/");
	// The Servers page is the site's Play page now (#944): old links land there.
	if (head === "servers") {
		return { item: "servers", page: "site" };
	}
	const page = head === "content" ? "downloads" : head;
	if (!isPage(page)) {
		return null;
	}
	const item = WITH_ITEM.has(page) ? rest.join("/") || null : null;
	return { item, page };
}

/** The pages with their own card of the running Overcharge Storm. */
const hasStormCard = ({ item, page }: Place) =>
	page === "home" ||
	(page === "site" && (item === "servers" || item === "events"));

const HOME: Place = { item: null, page: "home" };
const currentPlace = () => placeOf(window.location.hash.slice(1)) ?? HOME;
const hashOf = ({ item, page }: Place) => (item ? `${page}/${item}` : page);

/** Run once before the app renders: the page it opens on, ready to draw. */
export const loadStartPage = () => loadPage(currentPlace().page);

/** The page the address names. */
function Page({
	caption,
	go,
	place,
}: {
	caption: CaptionMode;
	go: (id: string) => void;
	place: Place;
}) {
	const { item, page } = place;
	return (
		<>
			<LegacyDlc />
			{page === "home" && <HomePage onGo={go} />}
			{page === "downloads" && <ContentPage item={item} onGo={go} />}
			{page === "huds" && <HudsPage item={item} onGo={go} />}
			{page === "custom" && <CustomPage />}
			{page === "chat" && <ChatPage item={item} />}
			{page === "account" && <AccountPage />}
			{page === "settings" && <SettingsPage />}
			{page === "feed" && <FeedPage />}
			{page === "site" && (
				<SitePage
					feed={false}
					inset={caption === "custom"}
					path={`/${item ?? ""}`}
					visit={place}
				/>
			)}
		</>
	);
}

/**
 * The player's party under every page of the launcher's own, once signed in.
 * A titan.tf page in the window has the website's own bar. A start without
 * titan.tf has nothing to show, but once they are there they stay through an
 * outage: their questions keep the place in the queue, which is given away
 * after 90 seconds without one.
 */
function PartyBarsHere({ page }: { page: PageId }) {
	const { data: account } = useAccount();
	const online = useConnection().state === "online";
	const id = account?.user.id ?? null;
	const [reached, setReached] = useState<string | null>(null);
	if (online && id && reached !== id) {
		setReached(id);
	}
	return account && reached === id ? (
		<Suspense fallback={null}>
			<PartyBars bars={page !== "site"} unread={account.unreadNotifications} />
		</Suspense>
	) : null;
}

export function App() {
	const [place, setPlace] = useState<Place>(currentPlace);
	const { item, page } = place;
	const caption = useCaptionMode();
	useWindowChromeSync();
	useContentProgressListener();
	useFavoritesListener();
	useAccountSettings();
	useAccountFlair();
	useSiteTheme();
	useLiveUpdates();
	useConnectionWatch();
	useGameRunWatch();
	useQuietPage();
	useFolderLists();
	useNavLayoutSync();
	useNoticePage();
	useTwoStepWatch();
	const ban = useBanWatch();
	const customising = useCustomising() && !ban;

	// Each page change is a history entry, so Back and Forward work.
	const go = useCallback((id: string) => {
		const next = placeOf(id);
		if (next) {
			setPlace(next);
			pushPage(hashOf(next));
		}
	}, []);

	useSearchKey(!(ban || customising));

	// The shell is on screen: the startup splash (index.html) fades out, and
	// the pages it did not need are read.
	useEffect(() => {
		dismissSplash().then(loadLateParts);
	}, []);

	useEffect(() => {
		startHistory(hashOf(currentPlace()));
		const onHash = () => setPlace(currentPlace());
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, []);

	const onAuthError = useCallback((code: string) => {
		toast.error(signInErrorText(code));
	}, []);
	useEvent("auth://error", onAuthError);

	// Signing in or out changes everything account-bound (chat included).
	const client = useQueryClient();
	const onAuthChanged = useCallback(
		(signedIn: boolean) => {
			// A message that was not sent belongs to the account that wrote it.
			failedMessages.clear();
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
					// A new account is welcomed once it confirmed its age; a banned
					// one sees its ban instead.
					if (signedIn && account && !(needsAge(account) || banOf(account))) {
						toast.success(`Signed in as ${account.user.name}`);
					}
				})
				.catch(() => undefined);
		},
		[client]
	);
	useEvent("auth://changed", onAuthChanged);

	// "Sign in" on a titan.tf page inside the launcher: one sign-in for both.
	const onSiteSignIn = useCallback(() => {
		call("start_sign_in")
			.then(() => toast.info("Continue signing in in your browser"))
			.catch((error: unknown) => toast.error(errorMessage(error)));
	}, []);
	useEvent("site://sign-in", onSiteSignIn);

	return (
		<InstallProvider>
			<OthersFlairStyle />
			<NewSettingsSync />
			<div
				className="flex h-full flex-col bg-background text-foreground"
				data-caption={caption}
			>
				<div className="flex min-h-0 flex-1">
					{ban ? null : (
						<Sidebar
							caption={caption}
							item={item}
							onNavigate={go}
							page={page}
						/>
					)}
					<div
						className={cn(
							"relative flex min-w-0 flex-1 flex-col",
							caption === "native" && "pt-2"
						)}
					>
						{/* #710: the page runs up behind the window buttons (Windows)
						    or the top of the window (macOS), which floats over it
						    as a drag region; pages leave --ln-caption of room. */}
						{caption === "custom" ? <TitleBar /> : null}
						{caption === "overlay" ? (
							<div
								className="absolute inset-x-0 top-0 z-30 h-(--ln-caption)"
								data-slot="window-caption"
								data-tauri-drag-region
							/>
						) : null}
						<div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
							<main
								className="@container/main flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
								inert={customising}
							>
								<ConnectionBanner />
								{ban || hasStormCard(place) ? null : (
									<Suspense fallback={null}>
										<StormBar />
									</Suspense>
								)}
								{ban ? (
									<BanScreen ban={ban} />
								) : (
									<Page caption={caption} go={go} place={place} />
								)}
							</main>
							{ban || customising ? null : <PartyBarsHere page={page} />}
							{customising ? (
								// The page steps back while the sidebar is being arranged;
								// a click on it is done, like outside a menu.
								<button
									aria-hidden="true"
									className="fade-in absolute inset-0 animate-in bg-background/70 duration-150"
									onClick={() => setCustomising(false)}
									tabIndex={-1}
									type="button"
								/>
							) : null}
						</div>
					</div>
				</div>
				{ban ? null : (
					<>
						<AgeQuestion page={page} />
						<SiteConnect />
						<ModWindow />
						<SoundWindow />
						<PlayerCardLayer />
					</>
				)}
				<UpdatePrompt />
			</div>
		</InstallProvider>
	);
}
