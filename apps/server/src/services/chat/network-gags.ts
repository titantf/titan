// Gags and mutes that hold on every titan server (titantf/titan#813).
// Staff gag or mute a player on one server. titan-admin sends it with its
// length (`admin.comms`, setNetworkGag) and every titan server reads the marks
// back in the `comms` section; cross-server chat stops the player's lines too.
// The `admin.log` event of the same action marks the player for
// NETWORK_GAG_MS, unless a mark is there already. A mark ends with its undo
// (ungag, unmute, unsilence) or at `resetAt` (the `rate_limits` TTL removes
// the row). Each change also keeps its time (LAST_CHANGE_MS): a server that was
// offline sends its queue later, and an older change never undoes a newer one.
import { RateLimitModel } from "@hype/db";
import { type AdminLogAction, LIMITS } from "@hype/game-contract";

/** A gag or mute without a length holds this long (COMMS_DEFAULT_MINUTES in titan-admin). */
export const NETWORK_GAG_MS = 60 * 60_000;

/** The time of a change is kept as long as a server may still send an older one. */
const LAST_CHANGE_MS = LIMITS.maxPastSeconds * 1000;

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

/** The row with the time of the last change, in `count` as milliseconds. */
const changeKey = (mark: Mark, steamId: string) =>
	`chat.${mark}.changed.${steamId}`;

/** The change a logged staff action makes, null when it is about neither. */
export const networkGagChange = (
	action: AdminLogAction | null | undefined
): NetworkGagChange | null => (action ? (CHANGES[action] ?? null) : null);

/** The marks of `marks` that nobody changed after `at`. */
async function notChangedSince(
	steamId: string,
	marks: readonly Mark[],
	at: Date
): Promise<Mark[]> {
	const newer = await RateLimitModel.distinct("key", {
		count: { $gt: at.getTime() },
		key: { $in: marks.map((mark) => changeKey(mark, steamId)) },
	});
	return marks.filter((mark) => !newer.includes(changeKey(mark, steamId)));
}

/** Marks or clears what a logged action is about, unless a newer change is there. */
export async function markNetworkGag(
	steamId: string,
	change: NetworkGagChange,
	now = new Date()
): Promise<void> {
	const marks = await notChangedSince(steamId, change.marks, now);
	const keys = marks.map((mark) => markKey(mark, steamId));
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

/**
 * Mark the player until `until`, whatever was there; null lifts it. `at` is when
 * staff did it: false, and nothing changes, when a newer change is there already.
 */
export async function setNetworkGag(
	steamId: string,
	mark: Mark,
	until: Date | null,
	at = new Date()
): Promise<boolean> {
	const [open] = await notChangedSince(steamId, [mark], at);
	if (!open) {
		return false;
	}
	await RateLimitModel.updateOne(
		{ key: changeKey(mark, steamId) },
		{
			$set: {
				count: at.getTime(),
				resetAt: new Date(at.getTime() + LAST_CHANGE_MS),
			},
		},
		{ upsert: true }
	);
	const key = markKey(mark, steamId);
	if (!until) {
		await RateLimitModel.deleteOne({ key });
		return true;
	}
	await RateLimitModel.updateOne(
		{ key },
		{ $set: { count: 1, resetAt: until } },
		{ upsert: true }
	);
	return true;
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

/**
 * Lines for the game servers, without the website lines of players who are
 * gagged or muted in game: those stay on the website.
 */
export async function withoutGagged<
	T extends { steamId: string; web?: boolean },
>(rows: T[]): Promise<T[]> {
	const web = rows.filter((row) => row.web === true);
	if (web.length === 0) {
		return rows;
	}
	const gagged = await networkGaggedAmong(web.map((row) => row.steamId));
	return rows.filter((row) => !(row.web && gagged.has(row.steamId)));
}
