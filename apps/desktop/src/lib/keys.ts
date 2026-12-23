import type { QueryKey } from "@tanstack/react-query";

/** TanStack Query keys of the desktop UI (re-exported by queries.ts). */
export const keys = {
	account: ["account"],
	backups: ["backups"],
	chatChannels: ["chat", "channels"],
	content: ["content"],
	custom: ["custom"],
	files: ["pack-files"],
	game: ["game"],
	gameRun: ["game-run"],
	/** Refreshed with the custom folder. */
	huds: ["custom", "huds"],
	info: ["info"],
	legacy: ["legacy"],
	liveEvents: ["live-events"],
	/** What is new per part of titan.tf: the sidebar's counters (#1559). */
	news: ["news"],
	/** Refreshed with the notifications. */
	noticeSettings: ["notifications", "settings"],
	notifications: ["notifications"],
	pings: ["pings"],
	servers: ["servers"],
	sessions: ["sessions"],
	settings: ["settings"],
	tf2Running: ["tf2-running"],
	update: ["update"],
	windowChrome: ["window-chrome"],
} as const satisfies Record<string, QueryKey>;
