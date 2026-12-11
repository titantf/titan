// Public player card shared by every leaderboard.
import type { PlayerRef } from "@hype/contracts/stats";
import { mongoose, ProfileModel } from "@hype/db";
import type { StoredBirthday } from "../core/birthday";
import { BIRTHDAY_PROJECTION, isBirthdayToday } from "../core/birthday";
import { FLAIR_PROFILE_FIELD, flairRefOf } from "../flair/ref";
import {
	activeLoadoutPreset,
	loadNameTags,
	NAME_TAG_PROFILE_FIELD,
} from "../inventory/name-tags";
import { titleRefOf } from "../titles/holders";

export interface ProfileLean {
	_id: mongoose.Types.ObjectId;
	avatar?: string;
	birthday?: StoredBirthday | null;
	country?: string;
	credits?: number;
	flair?: unknown;
	gameSettings?: unknown;
	gems?: number;
	name?: string;
	nameColor?: string;
	score?: number;
	settings?: { timezone?: string | null } | null;
	stats?: Record<string, number | undefined>;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

const HEX_COLOR = /^[0-9a-f]{3,8}$/iu;

/** Public player fields; nameColor only when it is a plain hex colour (legacy injected it into a style attr). */
export const playerRef = (p: ProfileLean): PlayerRef => ({
	avatar: p.avatar ?? "",
	birthday: isBirthdayToday(p),
	flair: flairRefOf(p),
	name: p.name || p.steamId,
	nameColor: HEX_COLOR.test(p.nameColor ?? "") ? `#${p.nameColor}` : "",
	steamId: p.steamId,
	title: titleRefOf(p.userId) ?? undefined,
});

export const PLAYER_PROJECTION = {
	avatar: 1,
	...BIRTHDAY_PROJECTION,
	[FLAIR_PROFILE_FIELD]: 1,
	[NAME_TAG_PROFILE_FIELD]: 1,
	name: 1,
	nameColor: 1,
	steamId: 1,
	userId: 1,
} as const;

/**
 * Puts each player's worn name tags on their card (one batched read for the
 * board). A board still shows without tags when the read fails.
 */
export async function addNameTags(
	all: { player: PlayerRef; profile: ProfileLean | undefined }[]
): Promise<void> {
	const cards = all.filter(
		(c): c is { player: PlayerRef; profile: ProfileLean } => !!c.profile
	);
	if (cards.length === 0) {
		return;
	}
	try {
		const tags = await loadNameTags(
			cards.map((c) => ({
				preset: activeLoadoutPreset(c.profile.gameSettings),
				userId: c.profile.userId,
			}))
		);
		for (const card of cards) {
			const worn = tags.get(String(card.profile.userId));
			if (worn) {
				card.player.tags = worn;
			}
		}
	} catch {
		// Tags are decoration: the board stands without them.
	}
}

export const stat = (p: ProfileLean, key: string): number =>
	p.stats?.[key] ?? 0;

/** Key of core's {country, score, _id} index (the order of the keys matters). */
const COUNTRY_SCORE_INDEX: Record<string, 1 | -1> = Object.fromEntries([
	["country", 1],
	["score", -1],
	["_id", 1],
]);

/**
 * Top profiles by score (ties by _id), with the player-card fields plus
 * `extra`. `filter` narrows the board to a scope (./scope `scopeFilter`); it
 * never hides anybody else: private profiles and banned accounts are listed
 * on every board exactly as on the Global one.
 */
export async function topProfilesByScore(
	limit: number,
	extra: Record<string, 1> = {},
	filter: Record<string, unknown> = {}
): Promise<ProfileLean[]> {
	const query = ProfileModel.find(filter)
		.sort([
			["score", -1],
			["_id", 1],
		])
		.limit(limit)
		.select({ ...PLAYER_PROJECTION, ...extra });
	if ("country" in filter) {
		// A scope always reads {country, score, _id}: one range per stored
		// country value, merged in score order. Without the hint the planner may
		// keep a plan chosen for a large region (walk every score, drop the other
		// countries) for a country with a handful of players.
		query.hint(COUNTRY_SCORE_INDEX);
	}
	return await query.lean<ProfileLean[]>();
}

export async function profilesByUserIds(
	userIds: string[]
): Promise<ProfileLean[]> {
	return await ProfileModel.find({
		userId: { $in: userIds.map((id) => new mongoose.Types.ObjectId(id)) },
	})
		.select(PLAYER_PROJECTION)
		.lean<ProfileLean[]>();
}

/** Re-number `rank` 1..n in the current order. */
export function assignRanks<T extends { rank: number }>(rows: T[]): T[] {
	rows.forEach((r, i) => {
		r.rank = i + 1;
	});
	return rows;
}
