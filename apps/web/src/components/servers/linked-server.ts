import type { ServerView } from "./types";

/**
 * The server a join link names (/servers?connect=<host:port>, from Discord).
 * Anybody can write such a link, so only a server of our list counts.
 */
export const linkedServer = (
	servers: readonly ServerView[],
	connect: string
): ServerView | null =>
	servers.find((server) => server.address === connect) ?? null;

/** The page's address without the join: a reload does not join again. */
export function withoutJoin(href: string): string {
	const url = new URL(href);
	url.searchParams.delete("connect");
	return `${url.pathname}${url.search}${url.hash}`;
}
