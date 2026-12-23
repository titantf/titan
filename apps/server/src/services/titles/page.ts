// What the titles page, the home band and a profile show.
//
// Privacy: a private profile holds a title and wears the chip beside its
// name, but is never listed here by name. The page says "a private player";
// the home band leaves them out.
import { hasRole } from "@hype/auth";
import {
	PLAYER_REGIONS,
	type PlayerRegion,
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
import {
	DAILY_TITLE_IDS,
	type DailyTitleId,
	regionOwnerId,
	type TitleDef,
	titleAmountText,
	titleDef,
	titlePriority,
	titleValueText,
} from "@hype/contracts/titles-catalog";
import { DailyTitleModel, type mongoose, ProfileModel } from "@hype/db";

import { shownRole } from "../../lib/staff-buttons";
import { cached } from "../stats/cache";
import { countryCode } from "../stats/countries";

import { currentRows, type TitleRow, toTitleRow } from "./holders";
import { type MostHeld, mostHeldByTitle } from "./most-held";
import { DAY_MS, dayStart, utcDayKey, WEEK_MS, weekStartKey } from "./periods";
import { addNameTags, holderPlayers, viewerPlayer } from "./players";
import { dailyRace, RACE_TTL_MS, regionRaces, TITLES_CACHE } from "./race";
import type { Scored } from "./scores";

/** Leaders shown per race. */
export const RACE_SHOWN = 3;
/** Rows read for a profile's history line. */
const HISTORY_LIMIT = 500;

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

/** What every card is made from: the rows held now, the records, the names. */
interface CardData {
	most: Map<string, MostHeld>;
	players: Map<string, TitlePlayer | null>;
	rows: TitleRow[];
}

function toCard(
	def: TitleDef,
	{ most, players, rows }: CardData,
	ranked: Scored[],
	region: PlayerRegion | null
): PublicCard {
	const row = rows.find((r) => r.titleId === def.id);
	const record = most.get(def.id);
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
			mostHeld: record
				? { player: players.get(record.userId) ?? null, times: record.times }
				: null,
			name: def.name,
			race: toRaceRows(def.id, ranked),
			region,
			start: def.start,
			state,
			tone: def.tone,
		},
		ranked,
	};
}

/** Name tags on every named player of the page (holders and race leaders). */
function addTitleTags(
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
	return addNameTags(byUser);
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
			const [rows, most, races] = await Promise.all([
				currentRows(now),
				mostHeldByTitle(now),
				regionRaces(now),
			]);
			const players = await holderPlayers([...rows, ...most.values()]);
			const data: CardData = { most, players, rows };
			const daily: PublicCard[] = [];
			for (const id of DAILY_TITLE_IDS) {
				const def = titleDef(id);
				if (def) {
					// biome-ignore lint/performance/noAwaitInLoops: one aggregation at a time, each cached for a minute
					const ranked = await dailyRace(id as DailyTitleId, now);
					daily.push(toCard(def, data, ranked, null));
				}
			}
			const regions = PLAYER_REGIONS.flatMap((region) => {
				const def = titleDef(regionOwnerId(region.id));
				return def
					? [toCard(def, data, races.get(region.id) ?? [], region.id)]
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
	const [page, me] = await Promise.all([
		publicPage(now),
		viewer ? viewerPlayer(viewer.userId) : null,
	]);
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
			? {
					player: me,
					region: myRegion,
					staff: hasRole(shownRole(viewer.role), "admin"),
				}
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
