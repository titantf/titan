// Hero, YouTube and Twitch levels (#1431): what titan.tf counts for each role,
// raised to the level staff set by hand (./role-level-rows.ts). The levels and
// what they need are in @hype/contracts/role-levels.
//
//   Hero     an accepted Hero application is level 1
//   YouTube  approved sponsored videos; a YouTube creator tag is at least 1
//   Twitch   a Twitch creator tag is level 1 (streams are not recorded)
//
// Contributor and Donor levels have their own files (../social/
// profile-links.ts, ./donor-level-titles.ts). A player with a level holds the
// role's title: ./role-sync.ts grants it and takes it back.
import { ROLE_LEVEL_BADGE_COLORS } from "@hype/contracts/level-badges";
import {
	countedRoleLevel,
	ROLE_LEVELS,
	roleLevelOf,
} from "@hype/contracts/role-levels";
import {
	GamePlayerSocialModel,
	mongoose,
	ProfileModel,
	SponsorshipRequestModel,
	StaffApplicationModel,
} from "@hype/db";

import type { TitleDefinitionInput } from "./grants";
import { handSetLevels } from "./role-level-rows";

type ObjectId = mongoose.Types.ObjectId;

/** The roles whose level comes from this file; also their title keys. */
export const TITLE_LEVEL_ROLES = ["hero", "twitch", "youtube"] as const;
export type TitleLevelRole = (typeof TITLE_LEVEL_ROLES)[number];

/** The title items: the role's name in its badge's colour. */
export const TITLE_LEVEL_DEFINITIONS: readonly TitleDefinitionInput[] =
	TITLE_LEVEL_ROLES.map((role) => ({
		color: ROLE_LEVEL_BADGE_COLORS[role],
		key: role,
		text: ROLE_LEVELS[role].label,
	}));

type Levels = Map<string, number>;

interface ProfileRow {
	steamId?: string;
	userId: ObjectId;
}

async function heroLevels(only?: ObjectId[]): Promise<Levels> {
	const rows = await StaffApplicationModel.find(
		{
			position: "hero",
			status: "accepted",
			...(only ? { userId: { $in: only } } : {}),
		},
		{ userId: 1 }
	).lean<{ userId?: ObjectId | null }[]>();
	return new Map(
		rows.flatMap((row) =>
			row.userId ? [[String(row.userId), countedRoleLevel("hero", 1)]] : []
		)
	);
}

const profilesOf = (filter: Record<string, unknown>) =>
	ProfileModel.find(filter, { steamId: 1, userId: 1 }).lean<ProfileRow[]>();

/** User ids with a creator tag, by platform. */
async function taggedCreators(
	only?: ObjectId[]
): Promise<Record<"twitch" | "youtube", string[]>> {
	const known = only ? await profilesOf({ userId: { $in: only } }) : null;
	const rows = await GamePlayerSocialModel.find(
		{
			$or: [
				{ "creator.twitch": { $gt: "" } },
				{ "creator.youtube": { $gt: "" } },
			],
			...(known
				? {
						steamId: {
							$in: known.flatMap((p) => (p.steamId ? [p.steamId] : [])),
						},
					}
				: {}),
		},
		{ "creator.twitch": 1, "creator.youtube": 1, steamId: 1 }
	).lean<
		{
			creator?: { twitch?: string; youtube?: string } | null;
			steamId: string;
		}[]
	>();
	const profiles =
		known ??
		(await profilesOf({ steamId: { $in: rows.map((row) => row.steamId) } }));
	const userOfSteam = new Map(
		profiles.map((p) => [p.steamId ?? "", String(p.userId)])
	);
	const withTag = (platform: "twitch" | "youtube") =>
		rows.flatMap((row) => {
			const userId = userOfSteam.get(row.steamId);
			return userId && row.creator?.[platform] ? [userId] : [];
		});
	return { twitch: withTag("twitch"), youtube: withTag("youtube") };
}

/** Approved sponsored videos by user id. */
async function approvedVideos(only?: ObjectId[]): Promise<Levels> {
	const rows = await SponsorshipRequestModel.aggregate<{
		_id: ObjectId | null;
		videos: number;
	}>([
		{
			$match: {
				status: "approved",
				...(only ? { userId: { $in: only } } : {}),
			},
		},
		{ $group: { _id: "$userId", videos: { $sum: 1 } } },
	]);
	return new Map(
		rows.flatMap((row) => (row._id ? [[String(row._id), row.videos]] : []))
	);
}

/** The levels the automatic count reaches, by role and user id. */
export async function countedLevels(
	only?: ObjectId[]
): Promise<Record<TitleLevelRole, Levels>> {
	const [hero, tagged, videos] = await Promise.all([
		heroLevels(only),
		taggedCreators(only),
		approvedVideos(only),
	]);
	// A creator tag counts as the first video.
	const youtube: Levels = new Map(
		[...new Set([...videos.keys(), ...tagged.youtube])].map((userId) => [
			userId,
			countedRoleLevel("youtube", Math.max(1, videos.get(userId) ?? 0)),
		])
	);
	const twitch: Levels = new Map(
		tagged.twitch.map((userId) => [userId, countedRoleLevel("twitch", 1)])
	);
	return { hero, twitch, youtube };
}

/** Everyone with a Hero, Twitch or YouTube level, with the role's title key. */
export async function titleRoleHolders(
	only?: ObjectId[]
): Promise<(readonly [ObjectId, TitleLevelRole])[]> {
	const [counted, ...byHand] = await Promise.all([
		countedLevels(only),
		...TITLE_LEVEL_ROLES.map((role) => handSetLevels(role, only)),
	]);
	return TITLE_LEVEL_ROLES.flatMap((role, i) =>
		[...new Set([...counted[role].keys(), ...(byHand[i]?.keys() ?? [])])].map(
			(userId) => [new mongoose.Types.ObjectId(userId), role] as const
		)
	);
}

export interface ShownRoleLevel {
	/** 1 to 5. */
	level: number;
	role: TitleLevelRole;
}

/** A player's Hero, Twitch and YouTube levels for their profile. */
export async function shownRoleLevelsOf(
	userId: string
): Promise<ShownRoleLevel[]> {
	if (!mongoose.Types.ObjectId.isValid(userId)) {
		return [];
	}
	const only = [new mongoose.Types.ObjectId(userId)];
	const [counted, ...byHand] = await Promise.all([
		countedLevels(only),
		...TITLE_LEVEL_ROLES.map((role) => handSetLevels(role, only)),
	]);
	return TITLE_LEVEL_ROLES.flatMap((role, i) => {
		const level = roleLevelOf(
			counted[role].get(userId),
			byHand[i]?.get(userId)
		);
		return level > 0 ? [{ level, role }] : [];
	});
}
