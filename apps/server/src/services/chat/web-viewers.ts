// Who has a server's chat open on the website (titantf/titan#842). Each one is
// a `viewing` row of `chat_signals` (one per user and channel, so several tabs
// are one viewer) that their open chat streams keep fresh. Nothing takes a row
// away: closing the last tab stops the refresh, and VIEWER_TIMEOUT_MS later the
// person is gone from the list, without a line.
//
// Someone who was not there before is told to the server with one line, "Kiwi
// joined the chat from the web", in its channel and in its game chat. It is a
// `chat_player_lines` row like the joins of player-lines.ts and travels the
// same way. A reload or a reconnect finds the row still fresh and says nothing;
// the limits below keep the chat quiet when somebody comes and goes.
//
// Private profiles are counted without a name and get no line. Banned players
// are not viewers, gagged and muted ones get no line, and nobody is listed
// twice: who plays on the server is in its player list. Reading a chat needs
// sign-in, so there are no signed-out viewers to count.
import type { ChatViewers } from "@hype/contracts/chat";
import {
	ChatPlayerLineModel,
	ChatSignalModel,
	GameServerModel,
	GLOBAL_CHAT_CHANNEL,
	type mongoose,
	ProfileModel,
	VIEWING_SIGNAL,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { hitMongo } from "../../lib/rate-limit";
import { logEvent } from "../../lib/request-log";
import { getActiveBan } from "../core/bans";
import { LISTED_SERVERS } from "../servers/servers-live";
import { cached, clearCache } from "../stats/cache";
import { loadAuthors } from "./authors";
import { hiddenAuthorsOf } from "./blocked";
import { ObjectId } from "./db";
import type { ChatActor } from "./emotes";
import {
	byName,
	CHANNEL_MEMBERS_TTL_MS,
	countUnnamed,
	sharedChannelMembers,
} from "./members";
import { isNetworkGagged } from "./network-gags";
import { isPrivate } from "./player-lines";
import { chatServerDirectory } from "./servers";

/** An open stream says this often that its viewer is still there. */
export const VIEWER_REFRESH_MS = 20_000;
/**
 * Not heard from for this long: gone. Two refreshes may be lost, and it is
 * shorter than the life of the row (CHAT_SIGNAL_TTL_SECONDS).
 */
export const VIEWER_TIMEOUT_MS = 50_000;
/** One person joins one server's chat once in this time, as far as chat says. */
export const VIEWER_LINE_AGAIN_MS = 30 * 60_000;
/** Lines one person causes per VIEWER_WINDOW_MS, all servers together. */
export const VIEWER_LINES = 4;
const VIEWER_WINDOW_MS = 5 * 60_000;
/** Lines one server gets per minute, however many people come. */
export const VIEWER_LINES_PER_SERVER = 3;
const MINUTE_MS = 60_000;

/** Cache key prefix of the shared viewer reads (tests clear it). */
export const CHANNEL_VIEWERS_CACHE = "chat:viewers:";

/** A user with a channel open on the website. */
export interface WebViewer extends Pick<ChatActor, "steamId" | "userId"> {
	channel: string;
}

/* ---------------------------------- list ---------------------------------- */

const heardSince = (now: Date) => ({
	$gt: new Date(now.getTime() - VIEWER_TIMEOUT_MS),
});

async function readViewers(channel: string, now: Date): Promise<ChatViewers> {
	const rows = await ChatSignalModel.find(
		{ channel, createdAt: heardSince(now), kind: VIEWING_SIGNAL },
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	if (rows.length === 0) {
		return { count: 0, people: [] };
	}
	const steamIds = rows.map((r) => r.steamId);
	const [players, unnamed] = await Promise.all([
		sharedChannelMembers(channel),
		ProfileModel.find({
			"settings.privateProfile": true,
			steamId: { $in: steamIds },
		})
			.select("steamId")
			.lean<{ steamId: string }[]>(),
	]);
	const playing = new Set(players.map((p) => p.steamId));
	const hidden = new Set(unnamed.map((p) => p.steamId));
	const here = steamIds.filter((id) => !playing.has(id));
	const people = await loadAuthors(here.filter((id) => !hidden.has(id)));
	return { count: here.length, people: [...people.values()].sort(byName) };
}

/**
 * The web viewers of a server channel, shared by every stream and read of it
 * for a few seconds (as `sharedChannelMembers`). In Global the member list
 * already names who is on the website: this is only the count of those with a
 * private profile, and nothing at all without any.
 */
export async function sharedViewers(
	channel: string
): Promise<ChatViewers | undefined> {
	const global = channel === GLOBAL_CHAT_CHANNEL;
	const viewers = await cached<ChatViewers>(
		`${CHANNEL_VIEWERS_CACHE}${channel}`,
		CHANNEL_MEMBERS_TTL_MS,
		async () =>
			global
				? { count: await countUnnamed(channel), people: [] }
				: await readViewers(channel, new Date())
	);
	return global && viewers.count === 0 ? undefined : viewers;
}

/** The list without the people a reader blocked. */
export function withoutHidden(
	viewers: ChatViewers | undefined,
	hidden: ReadonlySet<string> | undefined
): ChatViewers | undefined {
	if (!(viewers && hidden?.size)) {
		return viewers;
	}
	const people = viewers.people.filter((p) => !hidden.has(p.steamId));
	const gone = viewers.people.length - people.length;
	return { count: viewers.count - gone, people };
}

/** The web viewers of a channel as `reader` sees them. */
export async function viewersFor(
	channel: string,
	reader: Pick<ChatActor, "userId"> | null
): Promise<ChatViewers | undefined> {
	const [viewers, hidden] = await Promise.all([
		sharedViewers(channel),
		hiddenAuthorsOf(reader),
	]);
	return withoutHidden(viewers, hidden);
}

/* ---------------------------------- line ---------------------------------- */

/** Whether the limits let this line through; counts it. */
async function withinLimits({ channel, steamId }: WebViewer): Promise<boolean> {
	const again = await hitMongo(
		`chat.viewer-line.${channel}.${steamId}`,
		VIEWER_LINE_AGAIN_MS
	);
	if (again.count > 1) {
		return false;
	}
	const person = await hitMongo(
		`chat.viewer-line.${steamId}`,
		VIEWER_WINDOW_MS
	);
	if (person.count > VIEWER_LINES) {
		return false;
	}
	// Last, so what one person tries never uses up the server's share.
	const server = await hitMongo(`chat.viewer-lines.${channel}`, MINUTE_MS);
	return server.count <= VIEWER_LINES_PER_SERVER;
}

/** Tell the server that somebody opened its chat; false when nothing is said. */
async function announce(viewer: WebViewer, now: Date): Promise<boolean> {
	const { channel, steamId } = viewer;
	const [playing, hidden, gagged] = await Promise.all([
		chatServerDirectory().playersIn(channel),
		isPrivate(steamId),
		isNetworkGagged(steamId, now),
	]);
	if (hidden || gagged || playing.includes(steamId)) {
		return false;
	}
	if (!(await withinLimits(viewer))) {
		return false;
	}
	await ChatPlayerLineModel.create({
		at: now,
		channel,
		kind: "join",
		players: [{ steamId }],
		web: true,
	});
	return true;
}

/* -------------------------------- presence -------------------------------- */

/** When the viewer's row was last fresh, before this call made it so again. */
async function refreshRow(
	{ channel, steamId, userId }: WebViewer,
	now: Date
): Promise<Date | null> {
	const row = await ChatSignalModel.findOneAndUpdate(
		{ channel, kind: VIEWING_SIGNAL, userId: new ObjectId(userId) },
		{ $set: { createdAt: now, steamId } },
		{ returnDocument: "before", upsert: true }
	).lean<{ createdAt: Date } | null>();
	return row?.createdAt ?? null;
}

/**
 * The viewer has the channel open now. True when they were not there before
 * and the server was told.
 */
export async function viewerSeen(
	viewer: WebViewer,
	now = new Date()
): Promise<boolean> {
	let before: Date | null;
	try {
		before = await refreshRow(viewer, now);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return false; // another tab opened at the same moment: it tells
		}
		throw error;
	}
	if (before && now.getTime() - before.getTime() < VIEWER_TIMEOUT_MS) {
		return false;
	}
	clearCache(`${CHANNEL_VIEWERS_CACHE}${viewer.channel}`);
	const told = await announce(viewer, now);
	logEvent("info", { action: "chat.viewer_joined", told });
	return told;
}

/** Whether the channel is a listed server and the viewer is not banned there. */
export async function mayBeSeen({
	channel,
	steamId,
}: WebViewer): Promise<boolean> {
	const server = await GameServerModel.findOne(
		{ address: channel, ...LISTED_SERVERS },
		{ tags: 1 }
	).lean<{ _id: mongoose.Types.ObjectId; tags?: string[] } | null>();
	return (
		server !== null &&
		(await getActiveBan(steamId, new Date(), server)) === null
	);
}

const failed = (error: unknown) =>
	logEvent("warn", { action: "chat.viewer_failed" }, error);

/**
 * Keep the viewer in the channel's list until `stop` (the stream closed). In
 * Global nobody is kept: see `sharedViewers`.
 */
export function keepViewing(viewer: WebViewer): { stop: () => void } {
	let timer: ReturnType<typeof setInterval> | undefined;
	let stopped = viewer.channel === GLOBAL_CHAT_CHANNEL;
	const refresh = () => {
		viewerSeen(viewer).catch(failed);
	};
	const start = async () => {
		const allowed = !stopped && (await mayBeSeen(viewer));
		// The stream may have closed meanwhile.
		if (allowed && !stopped) {
			timer = setInterval(refresh, VIEWER_REFRESH_MS);
			refresh();
		}
	};
	start().catch(failed);
	return {
		stop: () => {
			stopped = true;
			clearInterval(timer);
		},
	};
}
