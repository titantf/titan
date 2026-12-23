// Newest message of each chat channel, for the preview line of the channel
// list. Global shows every message (like its timeline), so its preview is
// the newest message of the whole network.
import type { ChatChannelLast } from "@hype/contracts/chat";
import { CHAT_PREVIEW_MAX } from "@hype/contracts/chat-limits";
import { splitMentions } from "@hype/contracts/chat-mentions";
import { ChatMessageModel, GLOBAL_CHAT_CHANNEL } from "@hype/db";

import { loadAuthors } from "./authors";
import { resolveEmotes } from "./emotes";
import type { ChatLiveRow } from "./live/hub";
import { shownMentions } from "./mention-people";

type LastRow = Pick<
	ChatLiveRow,
	"_id" | "channel" | "createdAt" | "mentions" | "message" | "steamId"
>;

const LAST_FIELDS = {
	channel: 1,
	createdAt: 1,
	mentions: 1,
	message: 1,
	steamId: 1,
};

/** One line of preview text: whitespace folded, cut on a character boundary. */
export function previewText(message: string): string {
	const flat = message.replace(/\s+/g, " ").trim();
	const chars = [...flat];
	return chars.length > CHAT_PREVIEW_MAX
		? `${chars.slice(0, CHAT_PREVIEW_MAX - 1).join("")}…`
		: flat;
}

/** A message with the current names of the players it mentions (#1568). */
const namedText = (
	row: LastRow,
	mentions: Awaited<ReturnType<typeof shownMentions>>
): string =>
	splitMentions(row.message ?? "", mentions.get(String(row._id)))
		.map(({ mention, text }) => (mention ? `@${mention.name}` : text))
		.join("");

/** Newest message matching `filter` (an index walk of one entry). */
const newest = (filter: { channel?: string }): Promise<LastRow | null> =>
	ChatMessageModel.findOne(filter, LAST_FIELDS)
		.sort({ _id: -1 })
		.lean<LastRow>()
		.exec();

/**
 * One indexed lookup per server channel ({ channel: 1, _id: -1 }): a few
 * dozen servers cost a few dozen index hits, where a $group over the
 * collection would read every message of those channels.
 */
async function newestPerServer(ids: string[]): Promise<LastRow[]> {
	const rows = await Promise.all(ids.map((channel) => newest({ channel })));
	return rows.filter((row): row is LastRow => row !== null);
}

/**
 * channel id → newest message, for the given channels (channels without
 * messages are left out), plus the emote images the previews use.
 */
export async function lastMessages(
	channelIds: readonly string[],
	viewerSteamId: string | null
): Promise<{
	emotes: Record<string, string>;
	last: Map<string, ChatChannelLast<Date>>;
}> {
	const wantsGlobal = channelIds.includes(GLOBAL_CHAT_CHANNEL);
	const servers = channelIds.filter((id) => id !== GLOBAL_CHAT_CHANNEL);
	const [perServer, overall] = await Promise.all([
		newestPerServer(servers),
		wantsGlobal ? newest({}) : Promise.resolve(null),
	]);
	const rows: [string, LastRow][] = perServer.map((r) => [r.channel, r]);
	if (overall) {
		rows.push([GLOBAL_CHAT_CHANNEL, overall]);
	}
	const mentions = await shownMentions(rows.map(([, r]) => r));
	const texts = rows.map(([, r]) => previewText(namedText(r, mentions)));
	const [authors, emotes] = await Promise.all([
		loadAuthors(rows.map(([, r]) => r.steamId)),
		resolveEmotes(texts),
	]);
	const last = new Map<string, ChatChannelLast<Date>>();
	rows.forEach(([channel, row], i) => {
		last.set(channel, {
			at: row.createdAt,
			author: authors.get(row.steamId)?.name ?? "Unknown",
			message: texts[i] ?? "",
			mine: viewerSteamId !== null && viewerSteamId === row.steamId,
		});
	});
	return { emotes, last };
}
