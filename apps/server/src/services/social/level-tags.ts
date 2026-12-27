// The career level, the role badge, the Contributor mark and the guild tag next to a player's
// picture or name, for the places whose own data has none of them: one read
// for all the players a page shows.
//
// The level is the shown one (core/shown-level.ts), public for every player:
// a private profile still shows its career level on its page, its card, its
// posts and the boards, and so are the two marks (core/player-marks.ts).
// The worn flair (#1604) is on every post of the player too: the picture of a
// row whose own data has none is drawn with it.
// The badge (#1502) is the one of the author cards: the staff role, unless they
// went undercover (#1242), else an active Titan+; staff with Titan+ of their
// own have `plus` beside it.
// Nothing else of the profile is in the answer. An id without a profile is
// left out, so the page draws nothing for it.
import type { LevelTags } from "@hype/contracts/social";
import { type mongoose, ProfileModel, UserModel } from "@hype/db";

import { isPlusActive, plusBeside, userBadge } from "../core/badges";
import { loadPlayerMarks } from "../core/player-marks";
import {
	levelTag,
	SHOWN_LEVEL_FIELDS,
	type ShownLevelSource,
} from "../core/shown-level";
import {
	FLAIR_PROFILE_FIELD,
	flairRefOf,
	UNUSUAL_PROFILE_FIELD,
} from "../flair/ref";
import { cached } from "../stats/cache";

/**
 * Short: every page asks for its own set of players, so a long-kept answer
 * showed one player with another level on each page (#2581).
 */
const CACHE_MS = 15_000;

/** The level tags of `steamIds`, by SteamID64, uncached. */
export async function readLevelTags(
	steamIds: readonly string[]
): Promise<LevelTags> {
	if (steamIds.length === 0) {
		return { levels: {} };
	}
	const profiles = await ProfileModel.find(
		{ steamId: { $in: [...steamIds] } },
		{
			_id: 0,
			[FLAIR_PROFILE_FIELD]: 1,
			plusUntil: 1,
			"settings.undercover": 1,
			steamId: 1,
			[UNUSUAL_PROFILE_FIELD]: 1,
			userId: 1,
			...SHOWN_LEVEL_FIELDS,
		}
	).lean<
		(ShownLevelSource & {
			flair?: unknown;
			plusUntil?: Date | null;
			settings?: { undercover?: boolean | null } | null;
			steamId: string;
			userId: mongoose.Types.ObjectId;
			wardrobe?: unknown;
		})[]
	>();
	const [marks, users] = await Promise.all([
		loadPlayerMarks(profiles.map((p) => String(p.userId))),
		UserModel.find({ _id: { $in: profiles.map((p) => p.userId) } })
			.select({ role: 1 })
			.lean<{ _id: mongoose.Types.ObjectId; role?: string | null }[]>(),
	]);
	const roles = new Map(users.map((user) => [String(user._id), user.role]));
	return {
		levels: Object.fromEntries(
			profiles.map((profile) => {
				const { contributor, guild } = marks.get(String(profile.userId)) ?? {};
				const badge = userBadge(
					profile.settings?.undercover
						? null
						: roles.get(String(profile.userId)),
					profile.plusUntil
				);
				const flair = flairRefOf(profile);
				return [
					profile.steamId,
					{
						...levelTag(profile),
						...(badge ? { badge } : {}),
						...(contributor ? { contributor } : {}),
						...(flair ? { flair } : {}),
						...(guild ? { guild } : {}),
						...plusBeside(badge, isPlusActive(profile.plusUntil)),
					},
				];
			})
		),
	};
}

/**
 * GET /api/social/levels: the same answer for everybody, at most 15 seconds
 * old. The order of the ids and repeats do not matter.
 */
export function levelTags(steamIds: readonly string[]): Promise<LevelTags> {
	const ids = [...new Set(steamIds)].sort();
	return cached(`social:level-tags:${ids.join(",")}`, CACHE_MS, () =>
		readLevelTags(ids)
	);
}
