// "New" badges a player has opened (nav entries such as `arcade` or
// `titan-farm`). The list lives on the profile, so a badge that was opened on
// one device stays gone on every device. Add-only, up to the newest
// `SEEN_BADGES_MAX`.
import { SEEN_BADGE_ID_PATTERN, SEEN_BADGES_MAX } from "@hype/contracts/core";
import { type mongoose, ProfileModel } from "@hype/db";

/** The stored list as the API sends it: a copy, valid ids only, oldest first. */
export function seenBadgesOf(
	profile: { seenBadges?: readonly unknown[] | null } | null | undefined
): string[] {
	const out: string[] = [];
	for (const id of profile?.seenBadges ?? []) {
		if (
			typeof id === "string" &&
			SEEN_BADGE_ID_PATTERN.test(id) &&
			!out.includes(id)
		) {
			out.push(id);
		}
	}
	return out.slice(-SEEN_BADGES_MAX);
}

/**
 * Adds `ids` to the profile's list in one atomic write and returns the full
 * list after it, or `null` when the profile no longer exists. Ids already
 * stored keep their place and new ones go to the end in the order sent. Past
 * `SEEN_BADGES_MAX` the oldest go: a badge that old no longer shows. Sending
 * the same ids again changes nothing, so a retry or a second device is
 * harmless. With `session` it is part of that transaction.
 */
export async function addSeenBadges(
	profileId: mongoose.Types.ObjectId,
	ids: readonly string[],
	session?: mongoose.ClientSession
): Promise<string[] | null> {
	const unique = [...new Set(ids)];
	const stored = { $ifNull: ["$seenBadges", []] };
	const profile = await ProfileModel.findOneAndUpdate(
		{ _id: profileId },
		[
			{
				$set: {
					seenBadges: {
						$slice: [
							{
								$concatArrays: [
									stored,
									{
										$filter: {
											cond: { $not: [{ $in: ["$$this", stored] }] },
											input: { $literal: unique },
										},
									},
								],
							},
							-SEEN_BADGES_MAX,
						],
					},
				},
			},
		],
		{ returnDocument: "after", session, updatePipeline: true }
	)
		.select({ seenBadges: 1 })
		.lean();
	return profile ? seenBadgesOf(profile) : null;
}
