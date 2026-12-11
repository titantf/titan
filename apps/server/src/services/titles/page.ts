// What the titles page, the home band and a profile show.
//
// Privacy: a private profile holds a title and wears the chip beside its
// name, but is never listed here by name. The page says "a private player";
// the home band leaves them out.
import { hasRole } from "@hype/auth";
import type { PlayerRegion } from "@hype/contracts/player-regions";
import {
	PLAYER_REGIONS,
	regionOfCountry,
} from "@hype/contracts/player-regions";
import type {
	HeldTitle,
	HomeTitleHolder,
	PlayerTitles,
	TitleCard,
	TitleHolder,
	TitlePlayer,
	TitleRaceRow,
	TitleStanding,
	TitlesPage,
} from "@hype/contracts/titles";
import type { DailyTitleId, TitleDef } from "@hype/contracts/titles-catalog";
import {
	DAILY_TITLE_IDS,
	regionOwnerId,
	titleAmountText,
	titleDef,
	titlePriority,
	titleValueText,
} from "@hype/contracts/titles-catalog";
import type { mongoose } from "@hype/db";
import { DailyTitleModel, ProfileModel } from "@hype/db";

import { FLAIR_PROFILE_FIELD, flairRefOf } from "../flair/ref";
import {
	activeLoadoutPreset,
	loadNameTags,
	NAME_TAG_PROFILE_FIELD,
} from "../inventory/name-tags";
import { cached } from "../stats/cache";
import { countryCode } from "../stats/countries";
import type { TitleRow } from "./holders";
import { currentRows, toTitleRow } from "./holders";
import { DAY_MS, dayStart, utcDayKey, WEEK_MS, weekStartKey } from "./periods";
import { dailyRace, RACE_TTL_MS, regionRaces, TITLES_CACHE } from "./race";
import type { Scored } from "./scores";

/** Leaders shown per race. */
export const RACE_SHOWN = 3;
/** Rows read for a profile's history line. */
const HISTORY_LIMIT = 500;

const HEX_COLOR = /^[0-9a-f]{3,8}$/iu;

interface HolderProfile {
	avatar?: string;
	flair?: unknown;
	name?: string;
	nameColor?: string;
	settings?: { privateProfile?: boolean | null } | null;
	steamId: string;
	userId: unknown;
}

/** Holder profiles by user id; a private one maps to null. */
async function holderPlayers(
	rows: TitleRow[]
): Promise<Map<string, TitlePlayer | null>> {
	const ids = [...new Set(rows.flatMap((r) => (r.userId ? [r.userId] : [])))];
	if (ids.length === 0) {
		return new Map();
	}
	const profiles = await ProfileModel.find({ userId: { $in: ids } })
		.select(
			`userId steamId name avatar nameColor settings.privateProfile ${FLAIR_PROFILE_FIELD}`
		)
		.lean<HolderProfile[]>();
	return new Map(
		profiles.map((p) => [
			String(p.userId),
			p.settings?.privateProfile === true
				? null
				: {
						avatar: p.avatar ?? "",
						flair: flairRefOf(p),
						name: p.name || p.steamId,
						nameColor: HEX_COLOR.test(p.nameColor ?? "")
							? (p.nameColor ?? "")
							: "",
						steamId: p.steamId,
					},
		])
	);
}

const toRaceRows = (titleId: string, rows: Scored[]): TitleRaceRow[] =>
	rows.slice(0, RACE_SHOWN).map((row, i) => ({
		place: i + 1,
		player: row.isPrivate ? null : row.player,
		qualified: row.qualified,
		text: titleAmountText(titleId, row.value),
		value: row.value,
	}));

function standing(
	titleId: string,
	rows: Scored[],
	userId: string,
	eligible: boolean
): TitleStanding {
	const index = rows.findIndex((row) => row.userId === userId);
	const mine = index >= 0 ? rows[index] : undefined;
	const value = mine?.value ?? 0;
	return {
		eligible,
		place: mine ? index + 1 : null,
		qualified: mine?.qualified ?? false,
		text: titleAmountText(titleId, value),
		value,
	};
}

interface PublicCard {
	card: Omit<TitleCard, "me">;
	ranked: Scored[];
}

function toCard(
	def: TitleDef,
	row: TitleRow | undefined,
	players: Map<string, TitlePlayer | null>,
	ranked: Scored[],
	region: PlayerRegion | null
): PublicCard {
	let state: TitleCard["state"] = "pending";
	let holder: TitleHolder | null = null;
	if (row?.revokedAt) {
		state = "revoked";
	} else if (row?.userId) {
		state = "held";
		holder = {
			awardedAt: row.awardedAt.toISOString(),
			player: players.get(row.userId) ?? null,
			rowId: row.rowId,
			text: titleValueText(def.id, row.value),
			value: row.value,
		};
	} else if (row) {
		state = "resting";
	}
	return {
		card: {
			boostPct: row?.boostPct ?? 0,
			holder,
			how: def.how,
			icon: def.icon,
			id: def.id,
			label: def.label,
			minimumText: def.minimumText,
			name: def.name,
			race: toRaceRows(def.id, ranked),
			region,
			state,
			tone: def.tone,
		},
		ranked,
	};
}

/**
 * Name tags on every named player of the page (holders and race leaders),
 * one batched read. The page still shows without tags when the read fails.
 */
async function addTitleTags(
	cards: PublicCard[],
	holders: Map<string, TitlePlayer | null>
): Promise<void> {
	const byUser = new Map<string, TitlePlayer[]>();
	const add = (userId: string, player: TitlePlayer) => {
		byUser.set(userId, [...(byUser.get(userId) ?? []), player]);
	};
	for (const [userId, player] of holders) {
		if (player) {
			add(userId, player);
		}
	}
	// Race rows share the `Scored.player` object (`toRaceRows`).
	for (const { ranked } of cards) {
		for (const row of ranked.slice(0, RACE_SHOWN)) {
			if (!row.isPrivate) {
				add(row.userId, row.player);
			}
		}
	}
	if (byUser.size === 0) {
		return;
	}
	try {
		const profiles = await ProfileModel.find({
			userId: { $in: [...byUser.keys()] },
		})
			.select(`userId ${NAME_TAG_PROFILE_FIELD}`)
			.lean<{ gameSettings?: unknown; userId: mongoose.Types.ObjectId }[]>();
		const tags = await loadNameTags(
			profiles.map((p) => ({
				preset: activeLoadoutPreset(p.gameSettings),
				userId: p.userId,
			}))
		);
		for (const [userId, players] of byUser) {
			const worn = tags.get(userId);
			for (const player of worn ? players : []) {
				player.tags = worn;
			}
		}
	} catch {
		// Tags are decoration: the page stands without them.
	}
}

interface PublicPage {
	daily: PublicCard[];
	regions: PublicCard[];
}

/** Everything on the page that is the same for every viewer (kept a minute). */
function publicPage(now: Date): Promise<PublicPage> {
	const today = utcDayKey(now);
	const monday = weekStartKey(now);
	return cached(
		`${TITLES_CACHE}page:${today}:${monday}`,
		RACE_TTL_MS,
		async () => {
			const rows = await currentRows(now);
			const players = await holderPlayers(rows);
			const rowOf = (id: string) => rows.find((row) => row.titleId === id);
			const races = await regionRaces(now);
			const daily: PublicCard[] = [];
			for (const id of DAILY_TITLE_IDS) {
				const def = titleDef(id);
				if (def) {
					// biome-ignore lint/performance/noAwaitInLoops: one aggregation at a time, each cached for a minute
					const ranked = await dailyRace(id as DailyTitleId, now);
					daily.push(toCard(def, rowOf(id), players, ranked, null));
				}
			}
			const regions = PLAYER_REGIONS.flatMap((region) => {
				const def = titleDef(regionOwnerId(region.id));
				return def
					? [
							toCard(
								def,
								rowOf(def.id),
								players,
								races.get(region.id) ?? [],
								region.id
							),
						]
					: [];
			});
			await addTitleTags([...daily, ...regions], players);
			return { daily, regions };
		}
	);
}

export interface TitlesViewer {
	country?: string | null;
	role?: string | null;
	userId: string;
}

/** GET /api/titles: today's holders, the running races and the viewer's own numbers. */
export async function titlesPage(
	viewer: TitlesViewer | null,
	now: Date = new Date()
): Promise<TitlesPage> {
	const today = utcDayKey(now);
	const monday = weekStartKey(now);
	const page = await publicPage(now);
	const myRegion = viewer ? regionOfCountry(countryCode(viewer.country)) : null;
	return {
		daily: page.daily.map(({ card, ranked }) => ({
			...card,
			me: viewer ? standing(card.id, ranked, viewer.userId, true) : null,
		})),
		day: today,
		movesAt: new Date(dayStart(today).getTime() + DAY_MS).toISOString(),
		regions: page.regions.map(({ card, ranked }) => ({
			...card,
			// Only their own region's race is theirs to win.
			me:
				viewer && myRegion && card.region === myRegion
					? standing(card.id, ranked, viewer.userId, true)
					: null,
		})),
		viewer: viewer
			? { region: myRegion, staff: hasRole(viewer.role, "admin") }
			: null,
		week: monday,
		weekMovesAt: new Date(dayStart(monday).getTime() + WEEK_MS).toISOString(),
	};
}

/** Home page band: today's holders with a public profile, highest priority first. */
export function homeTitles(now: Date = new Date()): Promise<HomeTitleHolder[]> {
	const today = utcDayKey(now);
	const monday = weekStartKey(now);
	return cached(
		`${TITLES_CACHE}home:${today}:${monday}`,
		RACE_TTL_MS,
		async () => {
			const rows = (await currentRows(now)).filter(
				(row) => row.userId && !row.revokedAt && titleDef(row.titleId)
			);
			const players = await holderPlayers(rows);
			return rows
				.sort((a, b) => titlePriority(a.titleId) - titlePriority(b.titleId))
				.flatMap((row) => {
					const player = row.userId ? players.get(row.userId) : null;
					return player
						? [
								{
									id: row.titleId,
									player,
									text: titleValueText(row.titleId, row.value),
								},
							]
						: [];
				});
		}
	);
}

const toHeld = (row: TitleRow): HeldTitle[] => {
	const def = titleDef(row.titleId);
	return def
		? [
				{
					boostPct: row.boostPct,
					icon: def.icon,
					id: def.id,
					label: def.label,
					name: def.name,
					text: titleValueText(def.id, row.value),
					tone: def.tone,
					until: row.endsAt.toISOString(),
				},
			]
		: [];
};

/**
 * A profile's titles: held now, and how often each was held before (revoked
 * ones are not counted). Empty for a private profile unless `allowPrivate`
 * (the owner or staff is looking). Null when there is no such player.
 */
export async function playerTitles(
	steamId: string,
	allowPrivate: (userId: string) => boolean,
	now: Date = new Date()
): Promise<PlayerTitles | null> {
	const profile = await ProfileModel.findOne({ steamId })
		.select("userId settings.privateProfile")
		.lean<{
			settings?: { privateProfile?: boolean | null } | null;
			userId: mongoose.Types.ObjectId;
		}>();
	if (!profile) {
		return null;
	}
	const userId = String(profile.userId);
	if (profile.settings?.privateProfile === true && !allowPrivate(userId)) {
		return { current: [], history: [] };
	}
	const rows = (
		await DailyTitleModel.find({ userId: profile.userId })
			.sort({ day: -1 })
			.limit(HISTORY_LIMIT)
			.lean<Parameters<typeof toTitleRow>[0][]>()
	)
		.map(toTitleRow)
		.filter((row) => !row.revokedAt && row.startsAt <= now);
	const current = rows
		.filter((row) => row.endsAt > now)
		.sort((a, b) => titlePriority(a.titleId) - titlePriority(b.titleId))
		.flatMap(toHeld);
	const history = new Map<string, { lastDay: string; times: number }>();
	for (const row of rows) {
		// Newest first: the first row of a title is its last day.
		const seen = history.get(row.titleId);
		if (seen) {
			seen.times += 1;
		} else {
			history.set(row.titleId, { lastDay: row.day, times: 1 });
		}
	}
	return {
		current,
		history: [...history]
			.flatMap(([id, h]) => {
				const def = titleDef(id);
				return def
					? [{ id, lastDay: h.lastDay, name: def.name, times: h.times }]
					: [];
			})
			.sort((a, b) => titlePriority(a.id) - titlePriority(b.id)),
	};
}
