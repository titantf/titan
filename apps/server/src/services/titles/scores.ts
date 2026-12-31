// From raw numbers to a ranked list of players who may win.
//
// Not eligible: a number without a site profile (a player who never signed
// in), and banned players (an active site ban, or a game ban for every
// server; a ban limited to some game servers does not count). A private
// profile is eligible and is shown as "a private player".
import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	type PlayerRegion,
	regionOfCountry,
} from "@hype/contracts/player-regions";
import type { TitlePlayer } from "@hype/contracts/titles";
import {
	type DailyTitleId,
	REGION_OWNER_MIN_SECONDS,
	titleDef,
} from "@hype/contracts/titles-catalog";
import {
	BanModel,
	DailyTitleModel,
	type mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";

import { activeBanFilter } from "@hype/db/lib/bans";

import {
	FLAIR_PROFILE_FIELD,
	flairRefOf,
	UNUSUAL_PROFILE_FIELD,
} from "../flair/ref";
import { countryCode } from "../stats/countries";

import { addDays, dayPeriod, weekDays, weekStartKey } from "./periods";
import { type Ranked, rank, withoutOwnerBoost } from "./rank";
import {
	DAILY_SOURCES,
	type RawScore,
	weekGameXp,
	weekPlayedSeconds,
} from "./sources";

const HEX_COLOR = /^[0-9a-f]{3,8}$/i;

export interface Scored extends Ranked {
	isPrivate: boolean;
	player: TitlePlayer;
	/** False below the minimum (shown in the race, cannot win yet). */
	qualified: boolean;
	steamId: string;
}

interface ProfileRow {
	avatar?: string;
	country?: string;
	flair?: unknown;
	name?: string;
	nameColor?: string;
	plusUntil?: Date | null;
	settings?: { privateProfile?: boolean | null } | null;
	steamId: string;
	userId: mongoose.Types.ObjectId;
	wardrobe?: unknown;
}

const PROFILE_FIELDS = `userId steamId name avatar nameColor country plusUntil settings.privateProfile ${FLAIR_PROFILE_FIELD} ${UNUSUAL_PROFILE_FIELD}`;

const toPlayer = (p: ProfileRow): TitlePlayer => ({
	avatar: p.avatar ?? "",
	flair: flairRefOf(p),
	name: plainPlayerName(p.name) || p.steamId,
	nameColor: HEX_COLOR.test(p.nameColor ?? "") ? (p.nameColor ?? "") : "",
	steamId: p.steamId,
});

const toScored = (
	profile: ProfileRow,
	value: number,
	reachedAt: Date | null,
	qualified: boolean
): Scored => ({
	isPrivate: profile.settings?.privateProfile === true,
	player: toPlayer(profile),
	qualified,
	reachedAt,
	steamId: profile.steamId,
	userId: String(profile.userId),
	value,
});

/** Profiles of these players, without the banned ones, keyed like the input. */
export async function eligibleProfiles(
	keys: string[],
	by: "steamId" | "userId",
	now: Date
): Promise<Map<string, ProfileRow>> {
	if (keys.length === 0) {
		return new Map();
	}
	const profiles = await ProfileModel.find({ [by]: { $in: keys } })
		.select(PROFILE_FIELDS)
		.lean<ProfileRow[]>();
	const [bannedUsers, bans] = await Promise.all([
		UserModel.find({
			_id: { $in: profiles.map((p) => p.userId) },
			banned: true,
		})
			.select({ _id: 1 })
			.lean<{ _id: mongoose.Types.ObjectId }[]>(),
		// Bans for every server only: a ban on one game server is not a site ban.
		BanModel.find(
			activeBanFilter({ $in: profiles.map((p) => p.steamId) }, now, "site")
		)
			.select({ steamId: 1 })
			.lean<{ steamId: string }[]>(),
	]);
	const banned = new Set([
		...bannedUsers.map((u) => String(u._id)),
		...bans.map((b) => b.steamId),
	]);
	const out = new Map<string, ProfileRow>();
	for (const p of profiles) {
		if (!(banned.has(String(p.userId)) || banned.has(p.steamId))) {
			out.set(by === "userId" ? String(p.userId) : p.steamId, p);
		}
	}
	return out;
}

/** SteamIDs of the region owners of the week `day` is in (also the revoked ones). */
async function regionOwnersOf(day: string): Promise<Set<string>> {
	const monday = weekStartKey(dayPeriod(day).start);
	const rows = await DailyTitleModel.find({ day: monday, period: "week" })
		.select({ steamId: 1 })
		.lean<{ steamId?: string | null }[]>();
	return new Set(rows.flatMap((row) => (row.steamId ? [row.steamId] : [])));
}

/**
 * Everybody with a number for this daily title on this UTC day, best first,
 * banned players left out. A region owner's XP is compared without the
 * owner's bonus (rank.ts), in every XP race.
 */
export async function dailyScores(
	titleId: DailyTitleId,
	day: string,
	now: Date = new Date()
): Promise<Scored[]> {
	const source = DAILY_SOURCES[titleId];
	const minimum = titleDef(titleId)?.minimum ?? 0;
	let raw: RawScore[] = await source.load(dayPeriod(day));
	if (titleId === "fast-learner" && raw.length > 0) {
		const owners = await regionOwnersOf(day);
		raw = raw.map((row) =>
			owners.has(row.key)
				? { ...row, value: withoutOwnerBoost(row.value) }
				: row
		);
	}
	const profiles = await eligibleProfiles(
		raw.map((row) => row.key),
		source.by,
		now
	);
	return rank(
		raw.flatMap((row) => {
			const profile = profiles.get(row.key);
			return profile && row.value > 0
				? [toScored(profile, row.value, row.reachedAt, row.value >= minimum)]
				: [];
		})
	);
}

export interface RegionScored extends Scored {
	/** XP earned in game in the week, as stored (the race compares `value`). */
	gameXp: number;
}

/**
 * The region races of the week that starts on `monday`: per region, every
 * eligible player with XP earned in game that week, best first.
 *
 * - Region: the country on the profile (`regionOfCountry`); a player without
 *   a country is in no race.
 * - `value` is what the race compares: the week's game XP, and for the
 *   player who held that region's title during the week, that XP without the
 *   owner's bonus.
 * - `qualified`: at least five hours played in the week.
 */
export async function regionScores(
	monday: string,
	now: Date = new Date()
): Promise<Map<PlayerRegion, RegionScored[]>> {
	const days = weekDays(monday);
	const xp = await weekGameXp(days);
	const out = new Map<PlayerRegion, RegionScored[]>();
	if (xp.size === 0) {
		return out;
	}
	const [profiles, played, owners] = await Promise.all([
		eligibleProfiles([...xp.keys()], "steamId", now),
		weekPlayedSeconds(days),
		regionOwnersOf(monday),
	]);
	for (const [steamId, gameXp] of xp) {
		const profile = profiles.get(steamId);
		const region = regionOfCountry(countryCode(profile?.country));
		if (!(profile && region)) {
			continue;
		}
		const row: RegionScored = {
			...toScored(
				profile,
				owners.has(steamId) ? withoutOwnerBoost(gameXp) : gameXp,
				null,
				(played.get(steamId) ?? 0) >= REGION_OWNER_MIN_SECONDS
			),
			gameXp,
		};
		const rows = out.get(region);
		if (rows) {
			rows.push(row);
		} else {
			out.set(region, [row]);
		}
	}
	for (const [region, rows] of out) {
		out.set(region, rank(rows));
	}
	return out;
}

/** The day before a day key (the day a daily title was won on). */
export const dayBefore = (day: string): string => addDays(day, -1);
