// Anyone's medals (titantf/titan#769): what the Medals card on every profile
// needs beyond the levels and seasons reads, for any visitor, signed in or
// not. The family medals' progress (./progress.ts) and the legacy medals
// (../flair/legacy.ts), cut to what a medal shows: the
// donor total becomes the start of its tier and the join date its day.
// Nothing else of the account leaves here (no ids, emails or amounts).
//
// Privacy follows the profile: a private one answers only its owner and
// staff (`canViewProfile`), and only a public one may be cached publicly.
import {
	donorTierCents,
	type PlayerMedals,
} from "@hype/contracts/medal-progress";
import { type mongoose, ProfileModel, UserModel } from "@hype/db";

import { heldLegacyBadges } from "../flair/legacy";
import { socialForbidden, socialNotFound } from "../social/errors";
import { canViewProfile } from "../social/profiles";
import type { Viewer } from "../social/viewer";
import { cached, clearCache } from "../stats/cache";
import { medalProgress } from "./progress";

/** Server copy of a player's medals: they change with a level or a season. */
export const PLAYER_MEDALS_TTL_MS = 5 * 60_000;

interface MedalsProfile {
	settings?: { privateProfile?: boolean } | null;
	userId: mongoose.Types.ObjectId;
}

/** "2019-04-02T00:00:00.000Z": the day of a join date, no time. */
const dayOf = (iso: string | null): string | null =>
	iso ? `${iso.slice(0, 10)}T00:00:00.000Z` : null;

async function readMedals(
	steamId: string,
	userId: mongoose.Types.ObjectId
): Promise<PlayerMedals> {
	const user = await UserModel.findById(userId, { createdAt: 1 }).lean<{
		createdAt?: Date | null;
	}>();
	const [progress, legacy] = await Promise.all([
		medalProgress({
			createdAt: user?.createdAt ? new Date(user.createdAt) : null,
			steamId,
			userId: String(userId),
		}),
		heldLegacyBadges(steamId),
	]);
	return {
		flair: {
			badgeYear: legacy[0]?.year ?? null,
			owned: legacy.map((badge) => badge.id),
		},
		progress: {
			...progress,
			donatedCents: donorTierCents(progress.donatedCents),
			memberSince: dayOf(progress.memberSince),
		},
	};
}

/**
 * The medals `viewer` (null: signed out) may see of `steamId`. `shared` is
 * false for a private profile: its answer must never be cached publicly.
 * Throws 404 for an unknown player, 403 for a private profile.
 */
export async function playerMedalsFor(
	steamId: string,
	viewer: Viewer | null
): Promise<{ body: PlayerMedals; shared: boolean }> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ "settings.privateProfile": 1, userId: 1 }
	).lean<MedalsProfile>();
	if (!profile?.userId) {
		throw socialNotFound("This profile does not exist.");
	}
	if (!canViewProfile(profile, viewer)) {
		throw socialForbidden("This profile is private.");
	}
	const key = `medals:player:${String(profile.userId)}`;
	// The owner reads fresh (a new medal shows at once) and refreshes the
	// copy everyone else gets.
	if (viewer?.id === String(profile.userId)) {
		clearCache(key);
	}
	const body = await cached(key, PLAYER_MEDALS_TTL_MS, () =>
		readMedals(steamId, profile.userId)
	);
	return { body, shared: canViewProfile(profile, null) };
}
