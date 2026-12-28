// Gags and mutes that hold on every titan server (titantf/titan#813).
// Staff gag or mute a player on one server. titan-admin sends it with its
// length (`admin.comms`, setNetworkGag) and every titan server reads the marks
// back in the `comms` section; cross-server chat stops the player's lines too.
// The `admin.log` event of the same action marks the player for
// NETWORK_GAG_MS, unless a mark is there already. A mark ends with its undo
// (ungag, unmute, unsilence) or at `resetAt` (the `rate_limits` TTL removes
// the row).
import { RateLimitModel } from "@hype/db";
import type { AdminLogAction } from "@hype/game-contract";

/** A gag or mute without a length holds this long (COMMS_DEFAULT_MINUTES in titan-admin). */
export const NETWORK_GAG_MS = 60 * 60_000;

export type Mark = "gag" | "mute";
const MARKS: readonly Mark[] = ["gag", "mute"];

export interface NetworkGagChange {
	marks: readonly Mark[];
	on: boolean;
}

/** What a staff action marks or clears; a silence is a gag and a mute. */
const CHANGES: Partial<Record<AdminLogAction, NetworkGagChange>> = {
	gag: { marks: ["gag"], on: true },
	mute: { marks: ["mute"], on: true },
	silence: { marks: MARKS, on: true },
	ungag: { marks: ["gag"], on: false },
	unmute: { marks: ["mute"], on: false },
	unsilence: { marks: MARKS, on: false },
};

const markKey = (mark: Mark, steamId: string) => `chat.${mark}.${steamId}`;

/** The change a logged staff action makes, null when it is about neither. */
export const networkGagChange = (
	action: AdminLogAction | null | undefined
): NetworkGagChange | null => (action ? (CHANGES[action] ?? null) : null);

export async function markNetworkGag(
	steamId: string,
	change: NetworkGagChange,
	now = new Date()
): Promise<void> {
	const keys = change.marks.map((mark) => markKey(mark, steamId));
	if (!change.on) {
		await RateLimitModel.deleteMany({ key: { $in: keys } });
		return;
	}
	const resetAt = new Date(now.getTime() + NETWORK_GAG_MS);
	await Promise.all(
		keys.map((key) =>
			RateLimitModel.updateOne(
				{ key },
				[
					{
						$set: {
							count: 1,
							// A mark that still runs keeps the end staff gave it.
							resetAt: {
								$cond: [{ $gt: ["$resetAt", now] }, "$resetAt", resetAt],
							},
						},
					},
				],
				{ updatePipeline: true, upsert: true }
			)
		)
	);
}

/** Mark the player until `until`, whatever was there; null lifts it. */
export async function setNetworkGag(
	steamId: string,
	mark: Mark,
	until: Date | null
): Promise<void> {
	const key = markKey(mark, steamId);
	if (!until) {
		await RateLimitModel.deleteOne({ key });
		return;
	}
	await RateLimitModel.updateOne(
		{ key },
		{ $set: { count: 1, resetAt: until } },
		{ upsert: true }
	);
}

/** When the marks that run now end, null for one that is not there. */
export async function networkGagEnds(
	steamId: string,
	now = new Date()
): Promise<Record<Mark, Date | null>> {
	const rows = await RateLimitModel.find(
		{
			key: { $in: MARKS.map((mark) => markKey(mark, steamId)) },
			resetAt: { $gt: now },
		},
		{ key: 1, resetAt: 1 }
	).lean<{ key: string; resetAt: Date }[]>();
	const end = (mark: Mark) =>
		rows.find((row) => row.key === markKey(mark, steamId))?.resetAt ?? null;
	return { gag: end("gag"), mute: end("mute") };
}

export async function isNetworkGagged(
	steamId: string,
	now = new Date()
): Promise<boolean> {
	const row = await RateLimitModel.findOne(
		{
			key: { $in: MARKS.map((mark) => markKey(mark, steamId)) },
			resetAt: { $gt: now },
		},
		{ _id: 1 }
	).lean();
	return row !== null;
}

/** The players of `steamIds` who are gagged or muted now. */
export async function networkGaggedAmong(
	steamIds: readonly string[],
	now = new Date()
): Promise<Set<string>> {
	const owners = new Map(
		steamIds.flatMap((steamId) =>
			MARKS.map((mark) => [markKey(mark, steamId), steamId] as const)
		)
	);
	const rows = await RateLimitModel.find(
		{ key: { $in: [...owners.keys()] }, resetAt: { $gt: now } },
		{ key: 1 }
	).lean<{ key: string }[]>();
	return new Set(rows.flatMap((row) => owners.get(row.key) ?? []));
}
