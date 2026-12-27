// Newest message of each chat channel, for the preview line of the channel
// list. Global shows every message (like its timeline), so its preview is
// the newest message of the whole network.
import type { ChatChannelLast } from "@hype/contracts/chat";
import { chatPreview } from "@hype/contracts/chat-view";
import { ChatMessageModel, GLOBAL_CHAT_CHANNEL } from "@hype/db";

import { authorOfRow, loadAuthors } from "./authors";
import { hiddenAuthorsOf } from "./blocked";
import { type ChatActor, resolveEmotes } from "./emotes";
import type { ChatLiveRow } from "./live/hub";
import { shownMentions } from "./mention-people";
import { replacedRows } from "./replace";

type LastRow = Pick<
	ChatLiveRow,
	| "_id"
	| "channel"
	| "createdAt"
	| "discordName"
	| "mentions"
	| "message"
	| "steamId"
>;

const LAST_FIELDS = {
	channel: 1,
	createdAt: 1,
	discordName: 1,
	mentions: 1,
	message: 1,
	steamId: 1,
};

/**
 * Newest message matching `filter`, chat bubbles, team chat and the players the
 * viewer blocked (`hidden`) aside (a short index walk).
 */
const newest = (
	filter: { channel?: string },
	hidden: ReadonlySet<string>
): Promise<LastRow | null> =>
	ChatMessageModel.findOne(
		{
			...filter,
			bubble: { $ne: true },
			teamOnly: { $ne: true },
			...(hidden.size > 0 ? { steamId: { $nin: [...hidden] } } : {}),
		},
		LAST_FIELDS
	)
		.sort({ _id: -1 })
		.lean<LastRow>()
		.exec();

/**
 * One indexed lookup per server channel ({ channel: 1, _id: -1 }): a few
 * dozen servers cost a few dozen index hits, where a $group over the
 * collection would read every message of those channels.
 */
async function newestPerServer(
	ids: string[],
	hidden: ReadonlySet<string>
): Promise<LastRow[]> {
	const rows = await Promise.all(
		ids.map((channel) => newest({ channel }, hidden))
	);
	return rows.filter((row): row is LastRow => row !== null);
}

/**
 * channel id → newest message, for the given channels (channels without
 * messages are left out), plus the emote images the previews use. A player the
 * viewer blocked is passed over: the line is the newest one they may see.
 */
export async function lastMessages(
	channelIds: readonly string[],
	viewer: Pick<ChatActor, "steamId" | "userId"> | null
): Promise<{
	emotes: Record<string, string>;
	last: Map<string, ChatChannelLast<Date>>;
}> {
	const wantsGlobal = channelIds.includes(GLOBAL_CHAT_CHANNEL);
	const servers = channelIds.filter((id) => id !== GLOBAL_CHAT_CHANNEL);
	const hidden = await hiddenAuthorsOf(viewer);
	const [perServer, overall] = await Promise.all([
		newestPerServer(servers, hidden),
		wantsGlobal ? newest({}, hidden) : Promise.resolve(null),
	]);
	const channels = perServer.map((r) => r.channel);
	if (overall) {
		channels.push(GLOBAL_CHAT_CHANNEL);
	}
	const lines = await replacedRows(
		overall ? [...perServer, overall] : perServer
	);
	const rows = lines.map((r, i): [string, LastRow] => [channels[i] ?? "", r]);
	const mentions = await shownMentions(rows.map(([, r]) => r));
	const texts = rows.map(([, r]) =>
		chatPreview(r.message ?? "", mentions.get(String(r._id)))
	);
	const [authors, emotes] = await Promise.all([
		loadAuthors(rows.map(([, r]) => r.steamId)),
		resolveEmotes(texts),
	]);
	const last = new Map<string, ChatChannelLast<Date>>();
	rows.forEach(([channel, row], i) => {
		last.set(channel, {
			at: row.createdAt,
			author: authorOfRow(authors, row).name,
			message: texts[i] ?? "",
			mine: viewer?.steamId === row.steamId,
		});
	});
	return { emotes, last };
}
