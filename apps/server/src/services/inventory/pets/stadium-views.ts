// What the site and the game servers show of the pet stadiums (#3613).
import { petPower } from "@hype/contracts/pets/battle";
import { STADIUM_HOUR_MS, stadiumStats } from "@hype/contracts/pets/stadiums";
import type {
	StadiumDetail,
	StadiumFight,
	StadiumGuildRank,
	StadiumHolder,
	StadiumPet,
	StadiumReign,
	StadiumRow,
	StadiumsResponse,
	StadiumYou,
} from "@hype/contracts/pets/stadiums-api";
import {
	mongoose,
	PetStadiumBattleModel,
	PetStadiumDayModel,
	PetStadiumModel,
	PetStadiumReignModel,
} from "@hype/db";
import type { PetStadiumResponse } from "@hype/game-contract";

import { guildOfPlayer } from "../../farm/guild-land-state";
import { cached } from "../../stats/cache";
import { InventoryError } from "../errors";
import type { Owner } from "../items";
import { familyPet } from "./bred-pets";
import { stadiumsOfDay } from "./stadium-day";
import {
	playedName,
	playersByMap,
	playersStadium,
	rotationMaps,
	stadiumMap,
} from "./stadium-maps";
import { cardsOf, guildsOf } from "./stadium-players";
import {
	barredUntil,
	foodOf,
	guildKey,
	payDay,
	playerKey,
	type StadiumDoc,
	type StadiumPetRow,
} from "./stadium-state";

type ObjectId = mongoose.Types.ObjectId;

const PAGE_SIZE = 48;
const LAST_ROWS = 10;
const RANK_DAYS = 30;
const RANK_TTL_MS = 60_000;
const DAY_MS = 24 * STADIUM_HOUR_MS;

interface ReignRow {
	from: Date;
	guildId: ObjectId | null;
	guildName: string;
	to: Date | null;
	userId: ObjectId | null;
}

interface BattleRow {
	_id: ObjectId;
	at: Date;
	rounds: StadiumFight["rounds"];
	userId: ObjectId;
	won: boolean;
}

const NOBODY = { guildId: null, userId: null };

/** The ids in a holder's key, "guild:<id>" or "user:<id>". */
function holderIds(key: string | null): {
	guildId: string | null;
	userId: string | null;
} {
	const [kind, id = null] = key?.split(":") ?? [];
	if (kind === "guild") {
		return { guildId: id, userId: null };
	}
	return kind === "user" ? { guildId: null, userId: id } : NOBODY;
}

type Cards = Awaited<ReturnType<typeof cardsOf>>;
type Guilds = Awaited<ReturnType<typeof guildsOf>>;

const holderView = (
	{ guildId, userId }: { guildId: string | null; userId: string | null },
	guilds: Guilds,
	cards: Cards
): StadiumHolder => ({
	guild: (guildId && guilds.get(guildId)) || null,
	player: (userId && cards.get(userId)) || null,
});

/** The pets that are still there; one that is due home does not count. */
const present = ({ pets }: Pick<StadiumDoc, "pets">, now: Date) =>
	pets.filter((pet) => pet.homeAt > now);

const petView = (pet: StadiumPetRow) =>
	familyPet(pet, new Map([[pet.serial, pet.name]]));

const iso = (at: Date | null | undefined) => at?.toISOString() ?? null;

type RowDoc = Pick<
	StadiumDoc,
	"heldSince" | "holder" | "map" | "pets" | "protectedUntil"
>;

/** These maps as rows, with who holds them. */
async function rowsOf(
	maps: readonly { file: string; map: string; name: string; playing: number }[],
	docs: ReadonlyMap<string, RowDoc>,
	now: Date
): Promise<StadiumRow[]> {
	const ids = maps.map(({ map }) => holderIds(docs.get(map)?.holder ?? null));
	const [days, guilds, cards] = await Promise.all([
		stadiumsOfDay(now),
		guildsOf(ids.flatMap(({ guildId }) => guildId ?? [])),
		cardsOf(ids.flatMap(({ userId }) => userId ?? [])),
	]);
	return maps.map(({ file, map, name, playing }, i) => {
		const doc = docs.get(map);
		const pets = doc ? present(doc, now) : [];
		const held = pets.length > 0;
		const protectedUntil =
			doc?.protectedUntil && doc.protectedUntil > now
				? doc.protectedUntil
				: null;
		return {
			file,
			heldSince: held ? iso(doc?.heldSince) : null,
			holder: held ? holderView(ids[i] ?? NOBODY, guilds, cards) : null,
			lead: pets.slice(0, 1).flatMap(petView)[0] ?? null,
			map,
			name,
			pets: pets.length,
			playing,
			protectedUntil: held ? iso(protectedUntil) : null,
			today: days.has(map),
		};
	});
}

/** Guilds by the hours they held stadiums in the last days. */
const guildRanks = (now: Date): Promise<StadiumGuildRank[]> =>
	cached("pets:stadium-guilds", RANK_TTL_MS, async () => {
		const since = new Date(now.getTime() - RANK_DAYS * DAY_MS);
		const ranks = await PetStadiumReignModel.aggregate<{
			_id: ObjectId;
			held: number;
			ms: number;
		}>([
			{
				$match: {
					guildId: { $type: "objectId" },
					$or: [{ to: null }, { to: { $gt: since } }],
				},
			},
			{
				$group: {
					_id: "$guildId",
					held: { $sum: { $cond: [{ $eq: ["$to", null] }, 1, 0] } },
					ms: {
						$sum: {
							$subtract: [
								{ $ifNull: ["$to", now] },
								{ $max: ["$from", since] },
							],
						},
					},
				},
			},
			{ $sort: { ms: -1, _id: 1 } },
			{ $limit: LAST_ROWS },
		]);
		const guilds = await guildsOf(ranks.map(({ _id }) => String(_id)));
		return ranks.flatMap(({ _id, held, ms }) => {
			const guild = guilds.get(String(_id));
			return guild
				? [{ guild, held, hours: Math.floor(ms / STADIUM_HOUR_MS) }]
				: [];
		});
	});

async function todayCents(userId: Owner["userId"], now: Date): Promise<number> {
	const row = await PetStadiumDayModel.findOne(
		{ day: payDay(now), userId },
		{ cents: 1 }
	).lean<{ cents: number }>();
	return row?.cents ?? 0;
}

/** The keys a player holds stadiums under: their own, and their guild's. */
async function keysOf(userId: Owner["userId"]): Promise<string[]> {
	const id = new mongoose.Types.ObjectId(String(userId));
	const member = await guildOfPlayer(id);
	return member ? [guildKey(member.guild._id), playerKey(id)] : [playerKey(id)];
}

/** Every stadium, those of the day and the held ones first; `viewer` is null when signed out. */
export async function listStadiums(
	viewer: Owner | null,
	{ page, q }: { page: number; q: string },
	now = new Date()
): Promise<StadiumsResponse> {
	const [rotation, days, playing, held, guilds, here, cents, keys] =
		await Promise.all([
			rotationMaps(),
			stadiumsOfDay(now),
			playersByMap(now),
			PetStadiumModel.find({ holder: { $type: "string" } }).lean<
				StadiumDoc[]
			>(),
			guildRanks(now),
			viewer ? playersStadium(viewer.steamId, now) : null,
			viewer ? todayCents(viewer.userId, now) : 0,
			viewer ? keysOf(viewer.userId) : ([] as string[]),
		]);
	const docs = new Map(held.map((doc) => [doc.map, doc]));
	const isHeld = (map: string) => {
		const doc = docs.get(map);
		return doc ? present(doc, now).length > 0 : false;
	};
	const all = [...new Set([...rotation.keys(), ...docs.keys()])]
		.map((map) => ({
			file: rotation.get(map) ?? map,
			held: isHeld(map),
			map,
			name: playedName(rotation, map),
			playing: playing.get(map) ?? 0,
		}))
		.sort(
			(a, b) =>
				Number(days.has(b.map)) - Number(days.has(a.map)) ||
				Number(b.held) - Number(a.held) ||
				b.playing - a.playing ||
				a.name.localeCompare(b.name) ||
				a.map.localeCompare(b.map)
		);
	const words = q.toLowerCase();
	const found = words
		? all.filter(
				({ map, name }) =>
					map.includes(words) || name.toLowerCase().includes(words)
			)
		: all;
	const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
	const at = Math.min(page, pages);
	const own = all.filter(
		(row) => row.held && keys.includes(docs.get(row.map)?.holder ?? "")
	);
	const [rows, mine] = await Promise.all([
		rowsOf(found.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE), docs, now),
		rowsOf(own, docs, now),
	]);
	return {
		guilds,
		here: here && rotation.has(here) ? here : null,
		mine,
		now: now.toISOString(),
		page: at,
		pages,
		rows,
		todayCents: cents,
		total: found.length,
	};
}

const defenderView = (
	pet: StadiumPetRow,
	cards: Cards,
	viewer: Owner | null,
	now: Date
): StadiumPet[] => {
	const food = foodOf(pet, now);
	return petView(pet).map((view) => ({
		food,
		homeAt: pet.homeAt.toISOString(),
		mine: String(pet.userId) === String(viewer?.userId),
		pet: view,
		placedAt: pet.placedAt.toISOString(),
		player: cards.get(String(pet.userId)) ?? null,
		power: petPower(stadiumStats(pet.stats, food)),
	}));
};

async function youIn(
	doc: StadiumDoc | null,
	map: string,
	viewer: Owner,
	held: boolean,
	now: Date
): Promise<StadiumYou> {
	const [here, keys, cents] = await Promise.all([
		playersStadium(viewer.steamId, now),
		keysOf(viewer.userId),
		todayCents(viewer.userId, now),
	]);
	return {
		barredUntil: doc ? iso(barredUntil(doc, keys, now)) : null,
		here: here === map,
		inGuild: keys.length > 1,
		own: held && keys.includes(doc?.holder ?? ""),
		todayCents: cents,
	};
}

/** One stadium with its pets, its last battles and who held it before. */
export async function stadiumDetail(
	viewer: Owner | null,
	map: string,
	now = new Date()
): Promise<StadiumDetail> {
	const [rotation, playing, doc, battles, reigns] = await Promise.all([
		rotationMaps(),
		playersByMap(now),
		PetStadiumModel.findOne({ map }).lean<StadiumDoc>(),
		PetStadiumBattleModel.find({ map })
			.sort({ at: -1 })
			.limit(LAST_ROWS)
			.lean<BattleRow[]>(),
		PetStadiumReignModel.find({ map })
			.sort({ from: -1 })
			.limit(LAST_ROWS)
			.lean<ReignRow[]>(),
	]);
	if (!(rotation.has(map) || doc)) {
		throw new InventoryError(
			404,
			"STADIUM_NOT_FOUND",
			"No server plays this map, so it has no stadium."
		);
	}
	const pets = doc ? present(doc, now) : [];
	const people = [...pets, ...battles, ...reigns].flatMap(
		({ userId }) => userId ?? []
	);
	const place = {
		file: rotation.get(map) ?? map,
		map,
		name: playedName(rotation, map),
		playing: playing.get(map) ?? 0,
	};
	const [rows, cards, guilds, you] = await Promise.all([
		rowsOf([place], new Map(doc ? [[map, doc]] : []), now),
		cardsOf(people.map(String)),
		guildsOf(reigns.flatMap(({ guildId }) => guildId ?? []).map(String)),
		viewer ? youIn(doc, map, viewer, pets.length > 0, now) : null,
	]);
	const [row] = rows;
	if (!row) {
		throw new Error("A stadium has no row");
	}
	return {
		...row,
		battles: battles.map((battle) => fightView(battle, cards)),
		defenders: pets.flatMap((pet) => defenderView(pet, cards, viewer, now)),
		history: reigns.map((reign) => reignView(reign, guilds, cards)),
		inRotation: rotation.has(map),
		now: now.toISOString(),
		you,
	};
}

const fightView = (
	{ at, rounds, userId, won }: BattleRow,
	cards: Cards
): StadiumFight => ({
	at: at.toISOString(),
	challenger: cards.get(String(userId)) ?? null,
	rounds: rounds.map(({ challenger, defender, healthLeft, won: up }) => ({
		challenger,
		defender,
		healthLeft,
		won: up,
	})),
	won,
});

const reignView = (
	{ from, guildId, guildName, to, userId }: ReignRow,
	guilds: Guilds,
	cards: Cards
): StadiumReign => ({
	from: from.toISOString(),
	guildName,
	holder: holderView(
		{
			guildId: guildId ? String(guildId) : null,
			userId: userId ? String(userId) : null,
		},
		guilds,
		cards
	),
	to: iso(to),
});

/** One battle, for the player who just fought it. */
export async function stadiumFight(id: ObjectId): Promise<StadiumFight> {
	const battle = await PetStadiumBattleModel.findById(id).lean<BattleRow>();
	if (!battle) {
		throw new Error("A stadium battle is gone");
	}
	return fightView(battle, await cardsOf([String(battle.userId)]));
}

/** Who holds the stadium of a map, for the chat line of a game server. */
export async function stadiumForGame(
	rawMap: string,
	now = new Date()
): Promise<PetStadiumResponse> {
	const map = stadiumMap(rawMap);
	const [rotation, doc] = await Promise.all([
		rotationMaps(),
		PetStadiumModel.findOne({ map }).lean<StadiumDoc>(),
	]);
	const place = {
		file: map,
		map,
		name: playedName(rotation, map),
		playing: 0,
	};
	const [row] = await rowsOf([place], new Map(doc ? [[map, doc]] : []), now);
	const guild = row?.holder?.guild;
	return {
		holder: guild
			? `[${guild.tag}] ${guild.name}`
			: (row?.holder?.player?.name ?? ""),
		lead: row?.lead ? row.lead.name || row.lead.speciesName : "",
		name: place.name,
		pets: row?.pets ?? 0,
		stadium: rotation.has(map),
	};
}
