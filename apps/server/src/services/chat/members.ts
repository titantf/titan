// Who is in a chat channel. A server channel holds the players on that game
// server. Global reaches everyone, so it holds every player on a game server
// plus everyone online on the website (the same "online" as the home page's
// "on the website right now"). Who is on the website with a private profile is
// counted there and not named (web-viewers.ts `sharedViewers`); a game server's
// player list is public. Opening a channel reads the list fresh; the
// live stream and the fallback poll share one read per channel for
// CHANNEL_MEMBERS_TTL_MS, so many viewers cost one query.
import type { ChatViewers } from "@hype/contracts/chat";
import { GLOBAL_CHAT_CHANNEL, ProfileModel } from "@hype/db";

import { webOnlineFilter } from "../core/presence";
import { cached } from "../stats/cache";
import { type ChatAuthor, loadAuthors } from "./authors";
import { chatServerDirectory } from "./servers";

/** How long the stream and the poll reuse one member read of a channel. */
export const CHANNEL_MEMBERS_TTL_MS = 5000;

/** Cache key prefix of the shared member reads (tests clear it). */
export const CHANNEL_MEMBERS_CACHE = "chat:members:";

interface WebOnline {
	settings?: { privateProfile?: boolean } | null;
	steamId: string;
}

/** Everyone online on the website right now. */
async function webOnline(now: Date): Promise<WebOnline[]> {
	const rows = await ProfileModel.find(webOnlineFilter(now))
		.select({ "settings.privateProfile": 1, steamId: 1 })
		.lean<WebOnline[]>();
	return rows.filter((r) => r.steamId);
}

/** SteamID64s of who is in a channel, by whether its list names them. */
interface Present {
	named: string[];
	/** On the website only, with a private profile. */
	unnamed: string[];
}

async function presentIn(channel: string, now: Date): Promise<Present> {
	const global = channel === GLOBAL_CHAT_CHANNEL;
	const [playing, web] = await Promise.all([
		chatServerDirectory().playersIn(global ? null : channel),
		global ? webOnline(now) : Promise.resolve([]),
	]);
	const named = new Set<string>(playing);
	const unnamed: string[] = [];
	for (const { settings, steamId } of web) {
		if (!settings?.privateProfile) {
			named.add(steamId);
		} else if (!named.has(steamId)) {
			unnamed.push(steamId);
		}
	}
	return { named: [...named], unnamed };
}

/** SteamID64s of everyone present in `channel`: to count, never to name. */
export async function channelMemberIds(
	channel: string,
	now = new Date()
): Promise<string[]> {
	const { named, unnamed } = await presentIn(channel, now);
	return [...named, ...unnamed];
}

/** How many people in `channel` its member list leaves out. */
export const countUnnamed = async (
	channel: string,
	now = new Date()
): Promise<number> => (await presentIn(channel, now)).unnamed.length;

export const byName = (a: ChatAuthor, b: ChatAuthor) =>
	a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
	a.steamId.localeCompare(b.steamId);

/** Everyone in `channel` who may be named, by name; AFK players are marked away. */
export async function channelMembers(channel: string): Promise<ChatAuthor[]> {
	const ip = channel === GLOBAL_CHAT_CHANNEL ? null : channel;
	const [{ named }, awayIds] = await Promise.all([
		presentIn(channel, new Date()),
		chatServerDirectory().awayIn?.(ip) ?? [],
	]);
	const away = new Set<string>(awayIds);
	const authors = await loadAuthors(named);
	const members = [...authors.values()].map((a) =>
		away.has(a.steamId) ? { ...a, away: true } : a
	);
	return members.sort(byName);
}

/** `channelMembers`, shared by every stream and poll of the channel for a few seconds. */
export const sharedChannelMembers = (channel: string): Promise<ChatAuthor[]> =>
	cached(`${CHANNEL_MEMBERS_CACHE}${channel}`, CHANNEL_MEMBERS_TTL_MS, () =>
		channelMembers(channel)
	);

/** What a member list is compared by. */
type Member = Pick<ChatAuthor, "away" | "steamId">;

/** Who is in a member list and who of them is away, in a stable form (did it change?). */
const membersKey = (members: Member[]): string =>
	members
		.map((m) => (m.away ? `${m.steamId} away` : m.steamId))
		.sort()
		.join(",");

/** What a list of web viewers is compared by. */
interface ViewerList extends Pick<ChatViewers, "count"> {
	people: Member[];
}

/** The same for the web viewers of a channel. */
const viewersKey = (viewers: ViewerList | undefined): string =>
	viewers ? ` web ${viewers.count} ${membersKey(viewers.people)}` : "";

/**
 * The member list one stream's client shows: the last list it was sent, plus
 * the join and leave lines since (clients apply those themselves). A list is
 * due when the channel changed, and also when the lines led the client away
 * from it: someone who joined and dropped before the server ever listed them
 * leaves the channel's list unchanged, but not the client's (#1456).
 */
export function memberView(global: boolean) {
	let sent: string | null = null;
	let shown = new Set<string>();
	let movedAt = Number.NEGATIVE_INFINITY;
	return {
		/** Whether to send `members`, read at `readAt` (ms); taken as sent when true. */
		due(members: Member[], readAt: number, viewers?: ViewerList): boolean {
			const key = membersKey(members) + viewersKey(viewers);
			if (key === sent) {
				// A shared read may be older than the last line: the next one tells.
				const settled = readAt - movedAt >= CHANNEL_MEMBERS_TTL_MS;
				const same =
					shown.size === members.length &&
					members.every((m) => shown.has(m.steamId));
				if (same || !settled) {
					return false;
				}
			}
			sent = key;
			shown = new Set(members.map((m) => m.steamId));
			return true;
		},
		/** A join or leave line went out at `at` (ms). */
		line(kind: "join" | "leave", steamId: string, at: number): void {
			if (kind === "leave" && global) {
				return; // left a server, maybe still on the website: clients keep them
			}
			if (kind === "join") {
				shown.add(steamId);
			} else {
				shown.delete(steamId);
			}
			movedAt = at;
		},
	};
}
