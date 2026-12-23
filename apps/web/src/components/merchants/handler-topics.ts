// What the Handler talks about: the contracts page that is open (#1602).

import { TAB_HREF } from "@/components/contracts-hub/hub-tabs";

const TOPIC_PATHS = {
	...TAB_HREF,
	mine: "/workshop/contracts/mine",
	workshop: "/workshop/contracts",
} as const;

export type HandlerTopic = keyof typeof TOPIC_PATHS;

const TOPICS: ReadonlyMap<string, HandlerTopic> = new Map(
	(Object.keys(TOPIC_PATHS) as HandlerTopic[]).map((topic) => [
		TOPIC_PATHS[topic],
		topic,
	])
);

/**
 * The topic of a page. Null on a bare /contracts, which moves on to the
 * address of the player's saved tab at once.
 */
export const handlerTopic = (pathname: string): HandlerTopic | null =>
	TOPICS.get(pathname) ?? null;
