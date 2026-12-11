import type { QueryKey } from "@tanstack/react-query";

/** TanStack Query keys of the desktop UI (re-exported by queries.ts). */
export const keys = {
	account: ["account"],
	backups: ["backups"],
	content: ["content"],
	custom: ["custom"],
	game: ["game"],
	info: ["info"],
	notifications: ["notifications"],
	servers: ["servers"],
	settings: ["settings"],
	update: ["update"],
} as const satisfies Record<string, QueryKey>;
