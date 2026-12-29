import { noWayIn } from "./server-status";
import type { ServerView } from "./types";
import { serverName } from "./utils";

/**
 * The server a join link names (/servers?connect=<host:port>, from Discord),
 * by its name or its numbers. Anybody can write such a link, so only a server
 * of our list counts.
 */
export function linkedServer(
	servers: readonly ServerView[],
	connect: string
): ServerView | null {
	// The address of the page can hold it twice: then it is a list.
	const asked = String(connect).trim().toLowerCase();
	return (
		servers.find(
			(server) =>
				server.address.toLowerCase() === asked ||
				server.connectUrl.toLowerCase() === `steam://connect/${asked}`
		) ?? null
	);
}

/** What a join link says when it opens no game. */
export interface DeadLink {
	description: string;
	title: string;
}

/**
 * Why the link cannot join now, or null: the game opens. A full server is no
 * reason, a kept seat may be free. `statusKnown` false: "down" means unknown.
 */
export function deadLink(
	server: ServerView | null,
	statusKnown: boolean
): DeadLink | null {
	if (!server) {
		return {
			description: "It moved or closed. Pick another server on this page.",
			title: "This link leads to a server we no longer have",
		};
	}
	if (noWayIn(server, { statusKnown, steamId: null }) === "Down") {
		return {
			description:
				"It may be restarting. Try again in a minute, or pick another server on this page.",
			title: `${serverName(server)} is not answering right now`,
		};
	}
	return null;
}

/** The page's address without the join: a reload does not join again. */
export function withoutJoin(href: string): string {
	const url = new URL(href);
	url.searchParams.delete("connect");
	return `${url.pathname}${url.search}${url.hash}`;
}
