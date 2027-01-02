// What the game servers read of the pet stadiums: who holds one (#3613), what a
// player can do there from the menu in the game (#6994), and a battle that was
// just fought.
import { isBabyPet } from "@hype/contracts/pets/age";
import { petPower } from "@hype/contracts/pets/battle";
import { petBattleStats } from "@hype/contracts/pets/battle-stats";
import { shownPetFood } from "@hype/contracts/pets/care";
import {
	petColour,
	petRarity,
	petSize,
	petSkin,
} from "@hype/contracts/pets/genes";
import { petSpecies } from "@hype/contracts/pets/species";
import {
	STADIUM,
	stadiumLimits,
	stadiumStats,
} from "@hype/contracts/pets/stadiums";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import {
	GAME_SERVER_REGIONS,
	InventoryItemModel,
	type mongoose,
	PetStadiumBattleModel,
	PetStadiumModel,
} from "@hype/db";
import {
	type PetStadiumResponse,
	type PlayerStadiumResponse,
	STADIUM_PETS_MAX,
} from "@hype/game-contract";

import { tradedCopies } from "../auto-slot-rules";
import type { ClientSession, Id } from "../items";
import { isNumbered } from "./bred-pets";
import { unixOf } from "./list";
import { stadiumOfDay } from "./stadium-day";
import { playedName, rotationMaps, stadiumMap } from "./stadium-maps";
import { cardsOf } from "./stadium-players";
import { barredUntil, foodOf, type StadiumDoc } from "./stadium-state";
import { keysOf, present, rowsOf, todayCents } from "./stadium-views";
import { petStock } from "./stock";
import { PET_ROW_FIELDS, type PetRow } from "./views";
import { livePets } from "./worn";

type OwnStadiumPet = PlayerStadiumResponse["pets"][number];

/** The pets of a player that are looked at, the highest level first. */
const PETS_READ = 200;

/** How the first pet in a stadium looks; null: none, or a species that is no more. */
function leadPet(
	doc: StadiumDoc | null,
	now: Date
): PetStadiumResponse["leadPet"] {
	const pet = doc ? present(doc, now)[0] : undefined;
	const species = pet && petSpecies(pet.species);
	if (!species) {
		return null;
	}
	return {
		colour: petColour(pet.genes, species),
		size: petSize(pet.genes, species),
		skin: petSkin(pet.genes, species),
		species: species.id,
	};
}

/** Who holds the stadium of a map that is read already. */
async function holderFor(
	map: string,
	doc: StadiumDoc | null,
	now: Date
): Promise<Omit<PetStadiumResponse, "today" | "todayMap" | "todayName">> {
	const rotation = await rotationMaps();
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
		leadPet: leadPet(doc, now),
		name: place.name,
		pets: row?.pets ?? 0,
		stadium: rotation.has(map),
	};
}

const readStadium = (map: string) =>
	PetStadiumModel.findOne({ map }).lean<StadiumDoc>();

/** Who holds the stadium of a map, and where the one of the day is, for a game server. */
export async function stadiumForGame(
	rawMap: string,
	region: string,
	now = new Date()
): Promise<PetStadiumResponse> {
	const map = stadiumMap(rawMap);
	const own = GAME_SERVER_REGIONS.find((key) => key === region);
	const [shown, rotation, today] = await Promise.all([
		readStadium(map).then((doc) => holderFor(map, doc, now)),
		rotationMaps(),
		own ? stadiumOfDay(own, now) : null,
	]);
	return {
		...shown,
		today: today === map,
		todayMap: today ?? "",
		todayName: today ? playedName(rotation, today) : "",
	};
}

/** The same checks as `readyPets`, which has the last word. */
function stateOf(
	{ _id, pet }: PetRow,
	traded: ReadonlySet<string>,
	now: Date
): OwnStadiumPet["state"] {
	if (isBabyPet(pet.grownAt, now)) {
		return "baby";
	}
	if (shownPetFood(pet.food) < STADIUM.foodToEnter) {
		return "hungry";
	}
	return traded.has(String(_id)) ? "trade" : "ready";
}

/** The pets a player has at home: those that can go first, then the strongest. */
async function petsAtHome(userId: Id, now: Date): Promise<OwnStadiumPet[]> {
	const [rows, traded] = await Promise.all([
		InventoryItemModel.find(livePets({ userId }), PET_ROW_FIELDS)
			.sort({ "pet.xp": -1, _id: 1 })
			.limit(PETS_READ)
			.lean<PetRow[]>(),
		tradedCopies(userId, null),
	]);
	return rows
		.filter(isNumbered)
		.map((row) => ({
			copy: String(row._id),
			food: shownPetFood(row.pet.food),
			name: row.pet.name ?? "",
			power: petPower(stadiumStats(petBattleStats(row.pet), row.pet.food)),
			rarity: petRarity(row.pet.genes),
			species: row.pet.species,
			state: stateOf(row, traded, now),
			unusual: unusualView(row.unusual) !== null,
		}))
		.sort(
			(a, b) =>
				Number(b.state === "ready") - Number(a.state === "ready") ||
				b.power - a.power
		)
		.slice(0, STADIUM_PETS_MAX);
}

/** The pets in a stadium; `mine` marks the one of `userId`. */
async function petsInside(
	doc: StadiumDoc | null,
	userId: Id,
	now: Date
): Promise<PlayerStadiumResponse["defenders"]> {
	const pets = doc ? present(doc, now) : [];
	const cards = await cardsOf(pets.map((pet) => String(pet.userId)));
	return pets.map((pet) => {
		const food = foodOf(pet, now);
		return {
			food: shownPetFood(food),
			homeAt: unixOf(pet.homeAt),
			mine: String(pet.userId) === String(userId),
			name: pet.name,
			player: cards.get(String(pet.userId))?.name ?? "",
			power: petPower(stadiumStats(pet.stats, food)),
			rarity: petRarity(pet.genes),
			species: pet.species,
			unusual: unusualView(pet.unusual) !== null,
		};
	});
}

/** The times of a stadium that is held, and of a holder that lost it. */
function timesOf(
	doc: StadiumDoc | null,
	keys: readonly string[],
	held: boolean,
	now: Date
) {
	const safe =
		held && doc?.protectedUntil && doc.protectedUntil > now
			? doc.protectedUntil
			: null;
	return {
		barredUntil: unixOf(doc && barredUntil(doc, keys, now)),
		heldSince: unixOf(held ? doc?.heldSince : null),
		protectedUntil: unixOf(safe),
	};
}

/** The stadium of a map for one player; `open`: they can take part here. */
export async function playerStadium(
	userId: Id,
	rawMap: string,
	open: boolean,
	now = new Date()
): Promise<PlayerStadiumResponse> {
	const map = stadiumMap(rawMap);
	const doc = await readStadium(map);
	const [shown, keys, cents, defenders, pets, { foods }] = await Promise.all([
		holderFor(map, doc, now),
		keysOf(userId),
		todayCents(userId, now),
		petsInside(doc, userId, now),
		petsAtHome(userId, now),
		petStock(userId),
	]);
	const held = defenders.length > 0;
	const holder = doc?.holder ?? "";
	const own = held && keys.includes(holder);
	const places = stadiumLimits(
		holder.startsWith("user:") ? "user" : "guild"
	).pets;
	const inside = defenders.some(({ mine }) => mine);
	return {
		...timesOf(doc, keys, held, now),
		defenders,
		foods: foods.map(({ count, key, name }) => ({ count, key, name })),
		holder: shown.holder,
		name: shown.name,
		own,
		pets,
		room: !held || (own && !inside && defenders.length < places),
		stadium: open && shown.stadium,
		todayCents: cents,
	};
}

interface GameBattle {
	rounds: {
		challenger: string;
		defender: string;
		healthLeft: number;
		won: boolean;
	}[];
	won: boolean;
}

/** One battle, in the transaction that fought it. */
export async function battleForGame(
	id: mongoose.Types.ObjectId,
	session: ClientSession
): Promise<GameBattle> {
	const battle = await PetStadiumBattleModel.findById(
		id,
		{ rounds: 1, won: 1 },
		{ session }
	).lean<GameBattle>();
	if (!battle) {
		throw new Error("A stadium battle is gone");
	}
	return {
		rounds: battle.rounds.map(({ challenger, defender, healthLeft, won }) => ({
			challenger,
			defender,
			healthLeft,
			won,
		})),
		won: battle.won,
	};
}
