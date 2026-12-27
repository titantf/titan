import type { QueryKey } from "@tanstack/react-query";

/** TanStack Query keys of the desktop UI (re-exported by queries.ts). */
export const keys = {
	account: ["account"],
	backups: ["backups"],
	chatChannels: ["chat", "channels"],
	/** What shows before the name in game chat (#814). */
	chatPrefix: ["chat-prefix"],
	content: ["content"],
	/** The server TF2 is on (#1319). */
	currentGame: ["current-game"],
	custom: ["custom"],
	files: ["pack-files"],
	game: ["game"],
	gamebanana: ["gamebanana"],
	gameRun: ["game-run"],
	/** Refreshed with TF2's folder. */
	gameSettings: ["game", "settings"],
	/** Refreshed with the custom folder. */
	huds: ["custom", "huds"],
	info: ["info"],
	/** Who waits for others on a quiet server (#1922). */
	keyPrice: ["key-price"],
	legacy: ["legacy"],
	liveEvents: ["live-events"],
	/** Refreshed with the custom folder. */
	modUpdates: ["custom", "gamebanana"],
	/** What is new per part of titan.tf: the sidebar's counters (#1559). */
	news: ["news"],
	/** Refreshed with the notifications. */
	noticeSettings: ["notifications", "settings"],
	notifications: ["notifications"],
	/** Whether hats and frames of others show, as the account says (#668). */
	othersFlair: ["others-flair"],
	pings: ["pings"],
	servers: ["servers"],
	sessions: ["sessions"],
	settings: ["settings"],
	/** Refreshed with the custom folder. */
	sounds: ["custom", "sounds"],
	tf2Running: ["tf2-running"],
	update: ["update"],
	/** The latest updates of titan.tf (#1962). */
	updates: ["updates"],
	/** The last upload test's bytes per second (#1928). */
	uploadSpeed: ["upload-speed"],
	/** Who the site says is signed in: when they joined, what they saw (#2999). */
	viewer: ["viewer"],
	windowChrome: ["window-chrome"],
} as const satisfies Record<string, QueryKey>;
