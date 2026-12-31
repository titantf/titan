// The long-poll reads of /api/game/v1 that wait for a commit
// (ARCHITECTURE.md §7.2, §8; wire types: @hype/game-contract long-poll.ts):
//
//   POST /players:revs?wait&since   answers when a listed player's rev, the
//                                   server's boosts (#6311) or the published
//                                   build changed since `since`, or
//                                   a website action or a held event queued
//                                   something for a listed player
//                                   (player-push.ts)
//   GET  /rcon?wait                 answers when a console command is queued
//   GET  /private-messages?wait&after  (#1967) players-chat/private-messages/
//                                   deliver.ts, held by `holdUntil` here
//
// A call is answered at once when there is something to say, otherwise it is
// held until ./wake.ts wakes it (a change committed) or `wait` seconds passed.
// While the change stream behind the wake-ups is not running, a held call
// looks again every LONG_POLL_RECHECK_MS instead, so it is late, never deaf.
// When the process shuts down (lib/drain.ts) a held call answers at once
// with what it has, and no call is held after that.
// Every answer carries `wait`, which the plugin reads as "this API holds
// calls".
import { createHash } from "node:crypto";
import { RconCommandModel } from "@hype/db";
import {
	LONG_POLL,
	type RconClaimResponse,
	type RevsResponse,
} from "@hype/game-contract";

import { isDraining } from "../../../lib/drain";
import { serverBoostRev } from "../../servers/boosts/game";
import { claimRconCommands, UNANSWERED } from "../../servers/game";
import {
	type ClaimedPushes,
	claimPlayerPushes,
	releasePlayerPushes,
} from "../core/player-push";
import { ZERO_REV } from "../core/revs";
import { revsForServer } from "../core/snapshot";
import type { GameServerCtx, ObjectId } from "../core/types";
import { versionSectionBody } from "../server-admin/reads";
import {
	BOOST_WAKE_KEY,
	listenForWake,
	rconWakeKey,
	revWakeKey,
	VERSION_WAKE_KEY,
} from "./wake";

/** How often a held call looks again while no change stream wakes it. */
export const LONG_POLL_RECHECK_MS = 5000;

export interface HoldOptions {
	/** Whether commits wake held calls right now (the live hint feed is up). */
	live: () => boolean;
	/** Test seam: the clock. */
	now?: () => number;
	/** Test seam: the re-check interval while `live()` is false. */
	recheckMs?: number;
	/** Aborts when the plugin's connection is gone. */
	signal?: AbortSignal;
	/** Accepted `?wait=` in seconds (0: answer at once). */
	wait: number;
}

type Revs = Record<string, Record<string, string>>;
type Version = NonNullable<RevsResponse["version"]>;

export const digest = (value: unknown): string =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);

/**
 * Position of a revs answer: `<highest rev>.<digest of every listed rev>.<digest
 * of the build>.<rev of the server's boosts>`. It moves when a rev of a listed
 * player on this server moves, when such a player comes or goes, and when the
 * build or the boosts change.
 */
export function revsCursor(
	revs: Revs,
	version: Version,
	boostRev = "0"
): string {
	let highest = ZERO_REV;
	const rows = Object.keys(revs)
		.sort()
		.map((steamId) => {
			const sections = revs[steamId] ?? {};
			return [
				steamId,
				Object.keys(sections)
					.sort()
					.map((name) => {
						const rev = sections[name] ?? ZERO_REV;
						if (rev > highest) {
							highest = rev;
						}
						return [name, rev];
					}),
			];
		});
	return `${highest}.${digest(rows)}.${digest(version)}.${boostRev}`;
}

/** How long the next wait may last: to the deadline, or to the next re-check. */
const nextWait = (left: number, options: HoldOptions): number =>
	options.live()
		? left
		: Math.min(left, options.recheckMs ?? LONG_POLL_RECHECK_MS);

/**
 * Read until the answer is `settled`, the wait is over, the plugin's
 * connection is gone or the process shuts down, and return the last answer
 * read. Listening starts before the first read, so a commit between a read
 * and the wait still wakes the call.
 */
export async function holdUntil<T>(
	keys: readonly string[],
	options: HoldOptions,
	read: () => Promise<T>,
	settled: (answer: T) => boolean
): Promise<T> {
	const now = options.now ?? Date.now;
	const listener = listenForWake(keys);
	try {
		const deadline = now() + options.wait * 1000;
		for (;;) {
			// biome-ignore lint/performance/noAwaitInLoops: one read per wake-up
			const answer = await read();
			const left = deadline - now();
			if (
				settled(answer) ||
				left <= 0 ||
				options.signal?.aborted ||
				isDraining()
			) {
				return answer;
			}
			await listener.wait(nextWait(left, options), options.signal);
		}
	} finally {
		listener.close();
	}
}

/**
 * The queued pushes of the players present on `server`, claimed for this
 * answer. None for a connection that is gone; a claim whose connection
 * dropped during the read is given back.
 */
async function claimForAnswer(
	server: GameServerCtx,
	present: readonly string[],
	signal: AbortSignal | undefined
): Promise<ClaimedPushes | null> {
	if (signal?.aborted) {
		return null;
	}
	const claimed = await claimPlayerPushes(server._id, present);
	if (claimed.ids.length === 0) {
		return null;
	}
	if (signal?.aborted) {
		await releasePlayerPushes(server._id, claimed.ids);
		return null;
	}
	return claimed;
}

const pushFields = (
	claimed: ClaimedPushes | null
): Pick<RevsResponse, "hot" | "notices"> => ({
	...(claimed && Object.keys(claimed.hot).length > 0
		? { hot: claimed.hot }
		: {}),
	...(claimed && claimed.notices.length > 0
		? { notices: claimed.notices }
		: {}),
});

/** The revs of the listed players present on `server` (`POST /players:revs`). */
export async function holdRevs(
	server: GameServerCtx,
	steamIds: readonly string[],
	since: string | undefined,
	options: HoldOptions
): Promise<RevsResponse> {
	const now = options.now ?? Date.now;
	const read = async (): Promise<RevsResponse & { cursor: string }> => {
		const [revs, version, boostRev] = await Promise.all([
			revsForServer(server, steamIds),
			versionSectionBody(),
			serverBoostRev(server._id),
		]);
		const claimed = await claimForAnswer(
			server,
			Object.keys(revs),
			options.signal
		);
		return {
			boostRev,
			cursor: revsCursor(revs, version, boostRev),
			revs,
			serverTime: Math.floor(now() / 1000),
			version,
			wait: options.wait,
			...pushFields(claimed),
		};
	};
	if (options.wait === 0 || since === undefined) {
		return await read();
	}
	return await holdUntil(
		[BOOST_WAKE_KEY, VERSION_WAKE_KEY, ...steamIds.map(revWakeKey)],
		options,
		read,
		(answer) =>
			answer.cursor !== since ||
			answer.hot !== undefined ||
			answer.notices !== undefined
	);
}

/**
 * Give back commands claimed for a call whose connection was already gone:
 * no byte of them was sent, so they are queued again for the next call. With
 * their text: the claim took a password out of the stored one.
 */
async function releaseClaims(
	serverId: ObjectId,
	items: RconClaimResponse["items"]
): Promise<void> {
	await Promise.all(
		items.map(({ command, id }) =>
			RconCommandModel.updateOne(
				{ _id: id, issued: true, response: UNANSWERED, serverId },
				{ $set: { command, issued: false }, $unset: { issuedAt: 1 } }
			)
		)
	);
}

/**
 * Claim the queued console commands of `serverId`, oldest first
 * (`GET /rcon`). A command is claimed by the read that answers the call,
 * never while the call waits, and never for a connection that is gone. A
 * claim whose connection dropped during the read is given back. Console
 * commands are not repeated, so a claim nobody receives would be a command
 * that never runs.
 */
export async function holdRcon(
	serverId: ObjectId,
	options: HoldOptions
): Promise<RconClaimResponse> {
	const gone = () => options.signal?.aborted === true;
	const claim = async (): Promise<RconClaimResponse["items"]> => {
		if (gone()) {
			return [];
		}
		const items = await claimRconCommands(serverId, LONG_POLL.maxRconCommands);
		if (items.length > 0 && gone()) {
			await releaseClaims(serverId, items);
			return [];
		}
		return items;
	};
	if (options.wait === 0) {
		return { items: await claim(), wait: 0 };
	}
	return await holdUntil(
		[rconWakeKey(String(serverId))],
		options,
		async () => ({ items: await claim(), wait: options.wait }),
		(answer) => answer.items.length > 0
	);
}
