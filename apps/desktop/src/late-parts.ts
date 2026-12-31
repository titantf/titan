// The pages and windows the launcher reads after it is on screen (#1459).
// Home comes along at once. `loadLateParts` reads the rest while nothing else
// happens, so a click on a page still shows it at once.
import type { PageId } from "./components/sidebar";
import { type LatePart, late } from "./lib/late";
// Their looks stay in the one stylesheet of the start: index.css comes after
// them there, and the order decides which rule wins.
import "./components/branched-menu.css";
import "./components/downloads.css";
import "./components/file-tree.css";
import "./components/downloads-items.css";
import "./components/downloads-pack.css";

export const AccountPage = late(() =>
	import("./pages/account").then((m) => m.AccountPage)
);
export const ChatPage = late(() =>
	import("./pages/chat").then((m) => m.ChatPage)
);
export const ContentPage = late(() =>
	import("./pages/content").then((m) => m.ContentPage)
);
export const CustomPage = late(() =>
	import("./pages/custom").then((m) => m.CustomPage)
);
/** The Feed draws the website's own components (#677): read when visited. */
export const FeedPage = late(() =>
	import("./pages/feed").then((m) => m.FeedPage)
);
export const HudsPage = late(() =>
	import("./pages/huds").then((m) => m.HudsPage)
);
export const LateResults = late(() =>
	import("./components/late-results").then((m) => m.LateResults)
);
export const ModWindow = late(() =>
	import("./components/mod-window").then((m) => m.ModWindow)
);
export const SettingsPage = late(() =>
	import("./pages/settings").then((m) => m.SettingsPage)
);
export const SitePage = late(() =>
	import("./pages/site").then((m) => m.SitePage)
);
export const SoundWindow = late(() =>
	import("./components/sound-window").then((m) => m.SoundWindow)
);

const PARTS: Record<Exclude<PageId, "home">, LatePart> = {
	account: AccountPage,
	chat: ChatPage,
	custom: CustomPage,
	downloads: ContentPage,
	feed: FeedPage,
	huds: HudsPage,
	settings: SettingsPage,
	site: SitePage,
};

/** Reads the page the launcher opens on, so that it is drawn at once. */
export async function loadPage(page: PageId): Promise<void> {
	if (page !== "home") {
		// Without its code the page itself asks again and shows the error.
		await PARTS[page].load().catch(() => undefined);
	}
}

/** Read one by one, the likely ones first. */
const IN_TURN: readonly LatePart[] = [
	ContentPage,
	SitePage,
	ChatPage,
	SettingsPage,
	HudsPage,
	CustomPage,
	AccountPage,
	ModWindow,
	SoundWindow,
	LateResults,
];

/** The longest a part waits for a quiet moment. */
const IDLE_MS = 2000;

const quietMoment = () =>
	new Promise<void>((resolve) => {
		// WebKit (macOS, Linux) has no idle callback.
		if (typeof requestIdleCallback === "function") {
			requestIdleCallback(() => resolve(), { timeout: IDLE_MS });
		} else {
			setTimeout(resolve, 100);
		}
	});

export async function loadLateParts(): Promise<void> {
	for (const part of IN_TURN) {
		// biome-ignore lint/performance/noAwaitInLoops: one at a time, between frames
		await quietMoment();
		await part.load().catch(() => undefined);
	}
}
