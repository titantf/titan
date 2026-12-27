// The team list (legacy manage.php, #1333): every user with a staff role, once,
// with their Team levels standing. Owners also get what they manage: the game
// server flags, where they work and when the role ends.
import { staffRoleQuery } from "@hype/auth";
import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { TeamGrant, TeamMember } from "@hype/contracts/staff-people";
import { type mongoose, ProfileModel, UserModel } from "@hype/db";

import { summariesOf } from "../admin-xp/summary";
import { withTwoStep } from "../two-step/store";
import { staffGrantsBySteamId } from "./staff";

type ObjectId = mongoose.Types.ObjectId;

interface StaffUser {
	_id: ObjectId;
	image?: string | null;
	name: string;
	role: string;
	steamId?: string | null;
}

interface StaffProfile {
	/** The picture they show: their Steam picture or their Titan 3D avatar. */
	avatar?: string | null;
	name?: string | null;
	userId: ObjectId;
}

type Grants = Awaited<ReturnType<typeof staffGrantsBySteamId>>;

/** The settings of a role; one set without a grant has no flags and never ends. */
function grantOf(
	grants: Grants,
	steamId: string | null | undefined,
	twoStep: boolean
): TeamGrant {
	const grant = steamId ? grants.get(steamId) : undefined;
	return {
		expiresAt: grant?.expiresAt?.toISOString() ?? null,
		flags: grant?.flags ?? "",
		nickname: grant?.nickname ?? "",
		servers: grant?.servers ?? ["*"],
		twoStep,
	};
}

/** `manage`: the viewer can manage roles, so every row carries its `grant`. */
export async function listTeam(
	{ manage }: { manage: boolean },
	now = new Date()
): Promise<TeamMember[]> {
	const users = await UserModel.find(
		{ role: staffRoleQuery() },
		{ image: 1, name: 1, role: 1, steamId: 1 }
	)
		.sort({ name: 1 })
		.lean<StaffUser[]>();
	const [profiles, summaries, grants, secured] = await Promise.all([
		ProfileModel.find(
			{ userId: { $in: users.map((u) => u._id) } },
			{ avatar: 1, name: 1, userId: 1 }
		).lean<StaffProfile[]>(),
		summariesOf(users, now),
		manage ? staffGrantsBySteamId(users.flatMap((u) => u.steamId || [])) : null,
		manage ? withTwoStep(users.map((u) => u._id)) : null,
	]);
	const profileOf = new Map(profiles.map((p) => [String(p.userId), p]));
	return users.flatMap((user, i) => {
		const standing = summaries[i];
		if (!standing) {
			return [];
		}
		const id = String(user._id);
		const profile = profileOf.get(id);
		const { level, nextLevelXp, rank, rankName, today, xp } = standing;
		return {
			...(grants
				? {
						grant: grantOf(grants, user.steamId, secured?.has(id) ?? false),
					}
				: {}),
			id,
			image: profile?.avatar || user.image || null,
			level,
			name:
				plainPlayerName(profile?.name || user.name) || user.steamId || "Staff",
			nextLevelXp,
			rank,
			rankName,
			role: user.role,
			steamId: user.steamId ?? "",
			today,
			xp,
		};
	});
}
