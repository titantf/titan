// What other players see of a staff or contributor role (#1242): a player may
// hide their admin level and their contributor level (Settings > Privacy >
// Badges), and staff may go undercover (no staff tag, admin badge or chat
// icon anywhere). The player themselves and staff viewers still see it all;
// staff tools and moderation logs read the real role, never these.
// The game side is ../game/core/chat-icons.ts. The donor level (#676) rides
// along: its level only, never the total given. So do the Hero, YouTube and
// Twitch levels (#1431).
import type { AdminBadge } from "@hype/contracts/admin-xp";
import type { DonorLevel } from "@hype/contracts/donor-levels";
import { mongoose, ProfileModel } from "@hype/db";

import { profileAdminBadge } from "../admin-xp/badge";
import type { BadgeChoices } from "../game/core/chat-icons";
import { donorLevelOf } from "../titles/donor-level-titles";
import { type ShownRoleLevel, shownRoleLevelsOf } from "../titles/role-levels";
import type { ProfileLinksView } from "./profile-links";
import { isModerator, type Viewer } from "./viewer";

/** Profile fields to select for `BadgeChoices` (with the rest of `settings`). */
export const BADGE_CHOICE_FIELDS =
	"settings.hideAdminLevel settings.hideContributorLevel settings.undercover";

/** A Profile's `settings` as read with BADGE_CHOICE_FIELDS. */
export type BadgeChoicesSource = { settings?: BadgeChoices | null } | null;

/** True when a staff member hides their staff tag (undercover). */
export const isUndercover = (profile: BadgeChoicesSource | undefined) =>
	Boolean(profile?.settings?.undercover);

async function badgeChoicesOf(userId: string): Promise<BadgeChoices> {
	if (!mongoose.Types.ObjectId.isValid(userId)) {
		return {};
	}
	const profile = await ProfileModel.findOne({
		userId: new mongoose.Types.ObjectId(userId),
	})
		.select(BADGE_CHOICE_FIELDS)
		.lean<BadgeChoicesSource>();
	return profile?.settings ?? {};
}

/**
 * The admin badge and Contributor badge of a profile as this viewer sees
 * them: without the admin badge when hidden or undercover, and without the
 * contributor level when hidden (the Contributor badge itself stays, it
 * names public GitHub work). With the donor level (#676) and the Hero,
 * YouTube and Twitch levels (#1431), shown to everyone as the donor medals'
 * tier is.
 */
export async function shownRoleBadges(input: {
	contributor: ProfileLinksView["contributor"];
	role: string | null | undefined;
	userId: string;
	viewer: Viewer | null;
}): Promise<{
	adminBadge: AdminBadge | null;
	contributor: ProfileLinksView["contributor"];
	donor: DonorLevel | null;
	roleLevels: ShownRoleLevel[];
}> {
	const { contributor, role, userId, viewer } = input;
	const seesAll = viewer?.id === userId || isModerator(viewer);
	const [choices, donor, roleLevels] = await Promise.all([
		seesAll ? Promise.resolve<BadgeChoices>({}) : badgeChoicesOf(userId),
		// A failed read leaves the chip out, never the profile.
		donorLevelOf(userId).catch(() => null),
		shownRoleLevelsOf(userId).catch(() => []),
	]);
	const hideAdmin = Boolean(choices.undercover || choices.hideAdminLevel);
	return {
		adminBadge: hideAdmin ? null : await profileAdminBadge(userId, role),
		contributor:
			contributor && choices.hideContributorLevel
				? { ...contributor, level: null }
				: contributor,
		donor,
		roleLevels,
	};
}
