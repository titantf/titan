// The system lines between the messages of a channel: map starts, "is changing
// to" (titantf/titan#1513) and players who joined, left or moved
// (titantf/titan#1569). Every read of messages.ts brings the ones of its own
// time span, so scrolling back reads right; the live stream (live/web.ts)
// builds the same lines for new rows.
import { ChatMapLineModel, GLOBAL_CHAT_CHANNEL } from "@hype/db";

import { hiddenAuthorsOf } from "./blocked";
import type { ChatActor } from "./emotes";
import { CHANNEL_PAGE_LIMIT } from "./format";
import {
	type ChatMapChangeDto,
	type MapChangeSpan,
	mapChangeDtos,
	mapChangesIn,
} from "./map-changes";
import type { MapLineRow } from "./map-lines";
import {
	type ChatPresenceDto,
	playerLinesIn,
	spanFilter,
} from "./player-line-reads";

/** The system lines of one read, each list oldest first. */
export interface TimelineLines {
	events: ChatPresenceDto[];
	maps: ChatMapChangeDto[];
}

/** "is changing to" rows as clients show them. */
export async function mapLineDtos(
	rows: readonly MapLineRow[],
	global: boolean
): Promise<ChatMapChangeDto[]> {
	const items = await mapChangeDtos(rows, global);
	return items.map((item) => ({ ...item, phase: "changing" as const }));
}

/**
 * The "is changing to" lines of a span. The start of the new map has its own
 * row (map-changes.ts), so only the first of the two #1513 lines is read here.
 */
async function changingIn(
	channel: string,
	span: MapChangeSpan
): Promise<ChatMapChangeDto[]> {
	const global = channel === GLOBAL_CHAT_CHANNEL;
	const rows = await ChatMapLineModel.find({
		...(global ? {} : { channel }),
		...spanFilter(span),
		phase: "changing",
		shown: true,
	})
		.sort({ at: -1 })
		.limit(CHANNEL_PAGE_LIMIT)
		.lean<MapLineRow[]>();
	return mapLineDtos(rows.reverse(), global);
}

/** The system lines of `channel` in a span, without players the viewer blocked. */
export async function timelineIn(
	channel: string,
	span: MapChangeSpan,
	viewer: Pick<ChatActor, "userId"> | null
): Promise<TimelineLines> {
	const [events, starts, changing] = await Promise.all([
		hiddenAuthorsOf(viewer).then((hidden) =>
			playerLinesIn(channel, span, hidden)
		),
		mapChangesIn(channel, span),
		changingIn(channel, span),
	]);
	return {
		events,
		maps: [...starts, ...changing].sort(
			(a, b) => a.at.getTime() - b.at.getTime()
		),
	};
}

/** Where the next poll continues for system lines: the newest of both lists. */
export function eventsCursor(
	from: Date | null,
	lines: TimelineLines | null
): Date | null {
	const times = [
		from,
		lines?.events.at(-1)?.at ?? null,
		lines?.maps.at(-1)?.at ?? null,
	].filter((t): t is Date => t !== null);
	return times.length > 0
		? new Date(Math.max(...times.map((t) => t.getTime())))
		: null;
}
