// update_avatars.php: backfill missing avatars from the Steam Web API.
// Up to 16 batches of 100 random profiles with no avatar (or the legacy
// placeholder) → GetPlayerSummaries → Profile.avatar + User.image = avatarfull.
// GetPlayerSummaries takes at most 100 ids. When Steam answers 429 the run
// waits as long as Retry-After asks (when that is short) and tries the batch
// again, then stops cleanly: the "still missing" filter makes the next run
// carry on where this one stopped (#881). A player who signed up while Steam
// did not answer has the name "Steam <id>" too: it is filled in the same way.
import { type mongoose, ProfileModel, UserModel } from "@hype/db";
import { isSteamId64 } from "@hype/db/lib/steamid";

export const AVATAR_BATCHES = 16;
export const AVATAR_BATCH_SIZE = 100;
export const LEGACY_PLACEHOLDER_AVATAR = "assets/images/avatar.jpg";
/** Gap between two Steam calls of one run. */
export const AVATAR_BATCH_GAP_MS = 1000;
/** Tries of one batch after a 429 before the run stops. */
export const AVATAR_RATE_RETRIES = 2;
/** Wait used when a 429 has no usable Retry-After. */
export const AVATAR_RATE_WAIT_MS = 30_000;
/** A longer Retry-After stops the run at once (the next hourly run resumes). */
export const AVATAR_RATE_MAX_WAIT_MS = 120_000;

const DELTA_SECONDS = /^\d+$/u;

const MISSING = {
	$or: [
		{ avatar: "" },
		{ avatar: LEGACY_PLACEHOLDER_AVATAR },
		{ avatar: { $exists: false } },
	],
};

interface SteamPlayer {
	avatarfull?: string;
	personaname?: string;
	steamid: string;
}

/** Steam answered 429. `retryAfterMs` is null without a usable Retry-After. */
export class SteamRateLimited extends Error {
	readonly retryAfterMs: number | null;

	constructor(waitMs: number | null) {
		super("Steam API responded 429");
		this.name = "SteamRateLimited";
		this.retryAfterMs = waitMs;
	}
}

/** Retry-After in ms (seconds or an HTTP date); null when absent or bad. */
export function retryAfterMs(
	header: string | null,
	now = Date.now()
): number | null {
	const value = header?.trim();
	if (!value) {
		return null;
	}
	if (DELTA_SECONDS.test(value)) {
		return Number(value) * 1000;
	}
	const at = Date.parse(value);
	return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export async function fetchPlayerSummaries(
	apiKey: string,
	steamIds: string[],
	fetchImpl: typeof fetch = fetch,
	signal?: AbortSignal
): Promise<SteamPlayer[]> {
	const url = new URL(
		"https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/"
	);
	url.searchParams.set("key", apiKey);
	url.searchParams.set("steamids", steamIds.join(","));
	const res = await fetchImpl(url, {
		signal: signal ?? AbortSignal.timeout(15_000),
	});
	if (res.status === 429) {
		throw new SteamRateLimited(retryAfterMs(res.headers.get("retry-after")));
	}
	if (!res.ok) {
		throw new Error(`Steam API responded ${res.status}`);
	}
	const json = (await res.json()) as {
		response?: { players?: SteamPlayer[] };
	};
	return json.response?.players ?? [];
}

/** Resolves true after `ms`, or false as soon as `signal` aborts. */
export function waitUnlessAborted(
	ms: number,
	signal?: AbortSignal
): Promise<boolean> {
	if (signal?.aborted) {
		return Promise.resolve(false);
	}
	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve(true);
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			resolve(false);
		};
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

export interface AvatarRunResult {
	batches: number;
	missingBefore: number;
	/** The run stopped early on Steam's 429. */
	rateLimited: boolean;
	updated: number;
}

interface BackfillOptions {
	apiKey: string;
	fetchImpl?: typeof fetch;
	log?: (message: string, data?: Record<string, unknown>) => void;
	signal?: AbortSignal;
	/** Waits between calls and after a 429 (tests pass a fake). */
	wait?: (ms: number, signal?: AbortSignal) => Promise<boolean>;
}

/**
 * One batch from Steam, waiting and trying again on a short 429. Null when
 * the run must stop (429 again, a long Retry-After, or the job is aborted).
 */
async function summariesWithBackoff(
	steamIds: string[],
	options: BackfillOptions,
	attempt = 0
): Promise<SteamPlayer[] | null> {
	const { apiKey, fetchImpl, log, signal, wait = waitUnlessAborted } = options;
	try {
		return await fetchPlayerSummaries(apiKey, steamIds, fetchImpl, signal);
	} catch (error) {
		if (!(error instanceof SteamRateLimited)) {
			throw error;
		}
		const ms = error.retryAfterMs ?? AVATAR_RATE_WAIT_MS;
		const retry =
			attempt < AVATAR_RATE_RETRIES && ms <= AVATAR_RATE_MAX_WAIT_MS;
		log?.("Steam rate limited (429)", { attempt, retry, retryAfterMs: ms });
		if (!(retry && (await wait(ms, signal)))) {
			return null;
		}
		return summariesWithBackoff(steamIds, options, attempt + 1);
	}
}

interface MissingAvatar {
	name?: string;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/**
 * How many profiles miss an avatar and the random ones of this run, in one
 * read. The {avatar} index finds them, so only those profiles are opened, not
 * all of them; a pick per batch opened them 16 times an hour (#1516, #5235).
 */
async function pickMissing(): Promise<{
	missing: number;
	picked: MissingAvatar[];
}> {
	const [found] = await ProfileModel.aggregate<{
		missing: { count: number }[];
		picked: MissingAvatar[];
	}>([
		{ $match: MISSING },
		{ $project: { name: 1, steamId: 1, userId: 1 } },
		{
			$facet: {
				missing: [{ $count: "count" }],
				picked: [{ $sample: { size: AVATAR_BATCHES * AVATAR_BATCH_SIZE } }],
			},
		},
	]);
	return {
		missing: found?.missing[0]?.count ?? 0,
		picked: (found?.picked ?? []).filter((p) => isSteamId64(p.steamId)),
	};
}

/**
 * The name an account gets when Steam did not answer at its first sign-in
 * (packages/auth plugins/steam-user.ts, services/game/core/players.ts).
 */
const placeholderName = (steamId: string) => `Steam ${steamId}`;

/** Gives players who still have the placeholder their Steam name. */
async function fillNames(
	batch: MissingAvatar[],
	players: SteamPlayer[]
): Promise<void> {
	const names = new Map(players.map((p) => [p.steamid, p.personaname]));
	const ops = batch.flatMap(({ name: old, steamId, userId }) => {
		const name = names.get(steamId);
		return name && old === placeholderName(steamId)
			? [{ name, old, steamId, userId }]
			: [];
	});
	if (ops.length === 0) {
		return;
	}
	await ProfileModel.bulkWrite(
		ops.map(({ name, old, steamId }) => ({
			updateOne: { filter: { name: old, steamId }, update: { $set: { name } } },
		}))
	);
	await UserModel.bulkWrite(
		ops.map(({ name, old, userId }) => ({
			updateOne: {
				filter: { _id: userId, name: old },
				update: { $set: { name } },
			},
		}))
	);
}

export async function backfillAvatars(
	options: BackfillOptions
): Promise<AvatarRunResult> {
	const { log = () => undefined, signal, wait = waitUnlessAborted } = options;
	const { missing: missingBefore, picked } = await pickMissing();
	const result: AvatarRunResult = {
		batches: 0,
		missingBefore,
		rateLimited: false,
		updated: 0,
	};
	for (let batch = 1; batch <= AVATAR_BATCHES; batch += 1) {
		const valid = picked.slice(
			(batch - 1) * AVATAR_BATCH_SIZE,
			batch * AVATAR_BATCH_SIZE
		);
		if (signal?.aborted || valid.length === 0) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: batches are sequential (Steam rate limits)
		if (batch > 1 && !(await wait(AVATAR_BATCH_GAP_MS, signal))) {
			break;
		}
		result.batches += 1;
		const players = await summariesWithBackoff(
			valid.map((p) => p.steamId),
			{ ...options, wait }
		);
		if (!players) {
			result.rateLimited = !signal?.aborted;
			break;
		}
		// Before the avatars: a profile that has one is not looked at again.
		await fillNames(valid, players);
		const avatars = new Map(
			players
				.filter((p) => p.avatarfull)
				.map((p) => [p.steamid, p.avatarfull as string])
		);
		const ops = valid.flatMap((p) => {
			const avatar = avatars.get(p.steamId);
			return avatar ? [{ avatar, p }] : [];
		});
		if (ops.length) {
			// Conditional on "still missing" → re-runs never overwrite fresh avatars.
			const res = await ProfileModel.bulkWrite(
				ops.map(({ avatar, p }) => ({
					updateOne: {
						filter: { ...MISSING, steamId: p.steamId },
						update: { $set: { avatar } },
					},
				}))
			);
			await UserModel.bulkWrite(
				ops.map(({ avatar, p }) => ({
					updateOne: {
						filter: { _id: p.userId },
						update: { $set: { image: avatar } },
					},
				}))
			);
			result.updated += res.modifiedCount;
		}
		log(`batch ${batch}: ${ops.length}/${valid.length} avatars found`);
	}
	return result;
}
