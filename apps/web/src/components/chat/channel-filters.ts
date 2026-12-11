import type { ChatChannel } from "@hype/contracts/chat";

/** The list pane's filter (X's "All" dropdown). Client side over the loaded list. */
export type ChannelFilter = "all" | "players" | "empty";

export const CHANNEL_FILTERS: readonly { id: ChannelFilter; label: string }[] =
	[
		{ id: "all", label: "All" },
		{ id: "players", label: "Has players" },
		{ id: "empty", label: "Empty" },
	];

/** Players on the server plus the ones still connecting. */
const headcount = (channel: ChatChannel) =>
	channel.players + channel.connecting;

/**
 * Does `channel` belong under `filter`? "Has players": somebody is on it or
 * connecting. "Empty": open but nobody there. Unavailable servers only show
 * under "All" (nothing to filter them by).
 */
export function inFilter(channel: ChatChannel, filter: ChannelFilter): boolean {
	if (filter === "all") {
		return true;
	}
	if (!channel.joinable) {
		return false;
	}
	return filter === "players"
		? headcount(channel) > 0
		: headcount(channel) === 0;
}

export const filterChannels = (
	channels: readonly ChatChannel[],
	filter: ChannelFilter
): ChatChannel[] => channels.filter((c) => inFilter(c, filter));

/** How many channels each filter shows (the numbers in the dropdown). */
export function filterCounts(
	channels: readonly ChatChannel[]
): Record<ChannelFilter, number> {
	const counts: Record<ChannelFilter, number> = {
		all: 0,
		empty: 0,
		players: 0,
	};
	for (const channel of channels) {
		for (const { id } of CHANNEL_FILTERS) {
			if (inFilter(channel, id)) {
				counts[id] += 1;
			}
		}
	}
	return counts;
}

/**
 * The mini chat's channel dropdown: Global first, then servers with players
 * (fullest first), then the open empty ones in list order. Unavailable
 * servers are left out: they cannot be opened.
 */
export function pickerOrder(channels: readonly ChatChannel[]): ChatChannel[] {
	const global = channels.filter((c) => c.kind === "global");
	const servers = channels.filter((c) => c.kind !== "global" && c.joinable);
	const busy = servers
		.filter((c) => headcount(c) > 0)
		.sort((a, b) => headcount(b) - headcount(a));
	const quiet = servers.filter((c) => headcount(c) === 0);
	return [...global, ...busy, ...quiet];
}

/** The dropdown shows its own search field when it lists more channels than this. */
export const PICKER_SEARCH_ABOVE = 8;

/** Client-side search of the dropdown: name, map or country code. */
export function matchesChannel(channel: ChatChannel, query: string): boolean {
	const q = query.trim().toLowerCase();
	if (!q) {
		return true;
	}
	return [channel.name, channel.map, channel.countryId].some((field) =>
		field.toLowerCase().includes(q)
	);
}
