// update_avatars.php: backfill missing avatars from the Steam Web API.
// Up to 16 batches of 250 random profiles with no avatar (or the legacy
// placeholder) → GetPlayerSummaries → Profile.avatar + User.image = avatarfull.
import type { mongoose } from "@hype/db";
import { ProfileModel, UserModel } from "@hype/db";
import { isSteamId64 } from "@hype/db/lib/steamid";

export const AVATAR_BATCHES = 16;
export const AVATAR_BATCH_SIZE = 250;
export const LEGACY_PLACEHOLDER_AVATAR = "assets/images/avatar.jpg";

const MISSING = {
	$or: [
		{ avatar: "" },
		{ avatar: LEGACY_PLACEHOLDER_AVATAR },
		{ avatar: { $exists: false } },
	],
};

interface SteamPlayer {
	avatarfull?: string;
	steamid: string;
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
	if (!res.ok) {
		throw new Error(`Steam API responded ${res.status}`);
	}
	const json = (await res.json()) as {
		response?: { players?: SteamPlayer[] };
	};
	return json.response?.players ?? [];
}

export interface AvatarRunResult {
	batches: number;
	missingBefore: number;
	updated: number;
}

export async function backfillAvatars({
	apiKey,
	fetchImpl = fetch,
	log = () => undefined,
	signal,
}: {
	apiKey: string;
	fetchImpl?: typeof fetch;
	log?: (message: string, data?: Record<string, unknown>) => void;
	signal?: AbortSignal;
}): Promise<AvatarRunResult> {
	const missingBefore = await ProfileModel.countDocuments(MISSING);
	const result: AvatarRunResult = { batches: 0, missingBefore, updated: 0 };
	const tried = new Set<string>();
	for (let batch = 1; batch <= AVATAR_BATCHES; batch += 1) {
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: batches are sequential (Steam rate limits)
		const profiles = await ProfileModel.aggregate<{
			steamId: string;
			userId: mongoose.Types.ObjectId;
		}>([
			{ $match: { ...MISSING, steamId: { $nin: [...tried] } } },
			{ $sample: { size: AVATAR_BATCH_SIZE } },
			{ $project: { steamId: 1, userId: 1 } },
		]);
		const valid = profiles.filter((p) => isSteamId64(p.steamId));
		if (valid.length === 0) {
			break;
		}
		result.batches += 1;
		for (const p of valid) {
			tried.add(p.steamId);
		}
		const players = await fetchPlayerSummaries(
			apiKey,
			valid.map((p) => p.steamId),
			fetchImpl,
			signal
		);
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
