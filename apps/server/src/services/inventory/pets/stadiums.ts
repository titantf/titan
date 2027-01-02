// Pet stadiums (#3613): what a player does with one. They take an empty place,
// add a pet to the place of their guild, fight for the place of others, feed
// their pet there and call it back. The rules are in @hype/contracts/pets/stadiums,
// the state in ./stadium-state, and what the site shows in ./stadium-views. The
// menu in the game (#6994) does the same through `game`, the event it came with:
// then the change is one transaction with that event, and its game server says
// itself what happened.
import { petPower } from "@hype/contracts/pets/battle";
import { petBattleStats } from "@hype/contracts/pets/battle-stats";
import { type PetFoodKey, petFoodAfterMeal } from "@hype/contracts/pets/care";
import { petSpecies } from "@hype/contracts/pets/species";
import {
	STADIUM,
	type StadiumBattle,
	stadiumBattle,
	stadiumHomeAt,
	stadiumLimits,
	stadiumStats,
} from "@hype/contracts/pets/stadiums";
import { mongoose, PetStadiumBattleModel, PetStadiumModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { randomFloat } from "@hype/db/lib/fair";
import { outsideTransaction, withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../../lib/request-log";
import { countPetTask, countSitePetTask } from "../../challenges/pet-tasks";
import { guildOfPlayer } from "../../farm/guild-land-state";
import type { EventCtx } from "../../game/core/registry";
import { InventoryError, itemNotFound } from "../errors";
import { changePet } from "../item-gateway-pet";
import { holdPet } from "../item-gateway-trip";
import type { ClientSession, Owner } from "../items";
import { pruneLoadout } from "../loadout";
import { bredPetOf, type NumberedPet } from "./bred-pets";
import { eatOne } from "./care";
import { readyPets } from "./ready-pets";
import { announceStadium } from "./stadium-chat";
import { playersStadium, rotationMaps } from "./stadium-maps";
import { petName, tellBeaten } from "./stadium-notices";
import {
	barredUntil,
	foodOf,
	freeSlot,
	guildKey,
	playerKey,
	type StadiumClaimant,
	type StadiumDoc,
	type StadiumPetRow,
	saveStadium,
	sendHome,
	settleStadium,
	startReign,
	takeStadium,
} from "./stadium-state";

type ObjectId = mongoose.Types.ObjectId;

const refuse = (code: string, message: string) =>
	new InventoryError(409, code, message);

const noStadium = () =>
	new InventoryError(
		404,
		"STADIUM_NOT_FOUND",
		"No server plays this map, so it has no stadium."
	);

const tooSlow = () => refuse("STADIUM_BUSY", "Somebody was faster. Try again.");

const oid = (id: Owner["userId"]): ObjectId =>
	new mongoose.Types.ObjectId(String(id));

/** Their guild when they are in one, else the player. */
async function claimantOf(
	userId: ObjectId,
	session: ClientSession
): Promise<StadiumClaimant> {
	const guild = (await guildOfPlayer(userId, session))?.guild ?? null;
	return guild
		? { guild, key: guildKey(guild._id), kind: "guild", userId }
		: { guild: null, key: playerKey(userId), kind: "user", userId };
}

/** Theirs, also one they took before they joined a guild. */
const holds = (stadium: StadiumDoc, { key, userId }: StadiumClaimant) =>
	stadium.holder !== null && [key, playerKey(userId)].includes(stadium.holder);

/** One change of a stadium: taken, brought up to date, changed and written. */
async function changeStadium<T>(
	map: string,
	now: Date,
	change: (stadium: StadiumDoc, session: ClientSession) => Promise<T>
): Promise<T> {
	try {
		return await withTransaction(async (session) => {
			const stadium = await takeStadium(map, session);
			if (!stadium) {
				throw noStadium();
			}
			await settleStadium(stadium, now, session);
			const result = await change(stadium, session);
			await saveStadium(stadium, session);
			return result;
		});
	} catch (error) {
		// Two stadiums taken at the same moment: the index gives the place to one.
		throw isDuplicateKeyError(error) ? tooSlow() : error;
	}
}

/**
 * The stadium of a map in the rotation, made the first time somebody comes. A
 * game server knows who plays on it, so only the site looks where they are.
 */
async function openStadium(
	owner: Owner,
	map: string,
	now: Date,
	game: EventCtx | null
): Promise<void> {
	const rotation = await outsideTransaction(async () => await rotationMaps());
	if (!rotation.has(map)) {
		throw noStadium();
	}
	if (!game && (await playersStadium(owner.steamId, now)) !== map) {
		throw refuse(
			"NOT_ON_MAP",
			"You have to be on this map on a Titan server to do that."
		);
	}
	try {
		await PetStadiumModel.updateOne(
			{ map },
			{ $setOnInsert: { map } },
			{ upsert: true }
		);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		// Somebody else made it. That ends the transaction of an event.
		if (game) {
			throw tooSlow();
		}
	}
}

/** The line in chat, after the change is final and not on the game's own server. */
async function announce(
	map: string,
	what: { guild: string | null; won: boolean },
	owner: Owner,
	game: EventCtx | null
): Promise<void> {
	if (game) {
		const { _id } = game.server;
		game.afterCommit(() => announceStadium(map, what, owner, _id));
	} else {
		await announceStadium(map, what, owner);
	}
}

/** They lost this stadium just now and have to wait. */
function checkBarred(
	stadium: StadiumDoc,
	{ key, userId }: StadiumClaimant,
	now: Date
): void {
	if (barredUntil(stadium, [key, playerKey(userId)], now)) {
		throw refuse(
			"STADIUM_BARRED",
			`You lost this stadium. You can come back ${STADIUM.barredHours} hours after that.`
		);
	}
}

/** Move a pet from the bag into the stadium. */
async function moveIn(
	stadium: StadiumDoc,
	{ _id, itemId, pet, serial, unusual }: NumberedPet,
	food: number,
	userId: ObjectId,
	now: Date,
	session: ClientSession
): Promise<void> {
	if (!(await holdPet("stadium", userId, _id, stadium._id, session))) {
		throw itemNotFound();
	}
	stadium.pets.push({
		...bredPetOf({ _id, itemId, pet, serial, unusual }),
		food,
		foodAt: now,
		homeAt: stadiumHomeAt({ food, foodAt: now, placedAt: now }),
		name: pet.name ?? "",
		paidHours: 0,
		placedAt: now,
		stats: petBattleStats(pet),
		userId,
	});
	await pruneLoadout(userId, { itemIds: [itemId], session });
}

/** Take an empty stadium (true), or add a pet to the one of your guild. */
export async function placePet(
	owner: Owner,
	map: string,
	petId: string,
	now = new Date(),
	game: EventCtx | null = null
): Promise<boolean> {
	await openStadium(owner, map, now, game);
	const userId = oid(owner.userId);
	const taken = await changeStadium(map, now, async (stadium, session) => {
		const claimant = await claimantOf(userId, session);
		const own = holds(stadium, claimant);
		if (stadium.holder && !own) {
			throw refuse("STADIUM_HELD", "Somebody holds it. You have to fight.");
		}
		if (stadium.pets.some((there) => there.userId.equals(userId))) {
			throw refuse("PET_THERE", "You have a pet in this stadium already.");
		}
		const room = stadiumLimits(
			stadium.holder?.startsWith("user:") ? "user" : claimant.kind
		).pets;
		if (stadium.pets.length >= room) {
			throw refuse("STADIUM_FULL", "There is no room for another pet.");
		}
		checkBarred(stadium, claimant, now);
		const [pet] = await readyPets(
			userId,
			[petId],
			STADIUM.foodToEnter,
			now,
			session
		);
		if (!pet) {
			throw itemNotFound();
		}
		if (!own) {
			await startReign(stadium, claimant, now, session);
		}
		await moveIn(stadium, pet, pet.pet.food, userId, now, session);
		return own ? null : { guild: claimant.guild?.name ?? null };
	});
	if (taken) {
		await announce(map, { guild: taken.guild, won: false }, owner, game);
	}
	return taken !== null;
}

/** What each defender that fought has left of its food. */
function tireDefenders(
	{ pets }: StadiumDoc,
	{ rounds }: StadiumBattle,
	now: Date
): void {
	for (const index of new Set(rounds.map(({ defender }) => defender))) {
		const pet = pets[index];
		if (pet) {
			pet.food = Math.max(0, foodOf(pet, now) - STADIUM.foodPerFight);
			pet.foodAt = now;
			pet.homeAt = stadiumHomeAt(pet);
		}
	}
}

/** The same for the challengers, whose food is on the pet in the bag. */
async function tireChallengers(
	pets: readonly NumberedPet[],
	{ rounds }: StadiumBattle,
	userId: ObjectId,
	session: ClientSession
): Promise<{ food: number; pet: NumberedPet }[]> {
	const fought = new Set(rounds.map(({ challenger }) => challenger));
	const left = pets.map((pet, i) => ({
		food: Math.max(
			0,
			pet.pet.food - (fought.has(i) ? STADIUM.foodPerFight : 0)
		),
		pet,
	}));
	for (const i of fought) {
		const row = left[i];
		if (row) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
			await changePet(row.pet._id, userId, { food: row.food }, session);
		}
	}
	return left;
}

/** The holders are beaten: their pets go home, and they hear of it. */
async function takeOver(
	stadium: StadiumDoc,
	claimant: StadiumClaimant,
	by: string,
	now: Date,
	session: ClientSession
): Promise<void> {
	const lost = stadium.holder;
	const beaten = await sendHome(stadium, () => true, now, session);
	if (lost) {
		stadium.losers = [
			...(stadium.losers ?? []).filter(({ until }) => until > now),
			{
				holder: lost,
				until: new Date(now.getTime() + STADIUM.barredHours * 3_600_000),
			},
		];
	}
	await tellBeaten(beaten, stadium.map, by, session);
	await startReign(stadium, claimant, now, session);
}

/** Refused when there is nothing to fight for, or not now. */
function checkFight(
	stadium: StadiumDoc,
	claimant: StadiumClaimant,
	now: Date
): void {
	if (!stadium.holder) {
		throw refuse("STADIUM_EMPTY", "Nobody holds it. Put a pet in.");
	}
	if (holds(stadium, claimant)) {
		throw refuse("STADIUM_OWN", "This stadium is yours already.");
	}
	if (stadium.protectedUntil && stadium.protectedUntil > now) {
		throw refuse(
			"STADIUM_PROTECTED",
			"It was taken a moment ago. Try again when its protection is over."
		);
	}
	checkBarred(stadium, claimant, now);
}

/** Fight for a stadium with these pets, in this order. Returns the battle's id. */
export async function challengeStadium(
	owner: Owner,
	map: string,
	petIds: readonly string[],
	by: string,
	now = new Date(),
	game: EventCtx | null = null
): Promise<ObjectId> {
	await openStadium(owner, map, now, game);
	const userId = oid(owner.userId);
	const { battleId, guild, rounds, won } = await changeStadium(
		map,
		now,
		async (stadium, session) => {
			const claimant = await claimantOf(userId, session);
			checkFight(stadium, claimant, now);
			await freeSlot(claimant, session);
			const pets = await readyPets(
				userId,
				petIds,
				STADIUM.foodToEnter,
				now,
				session
			);
			const battle = stadiumBattle(
				pets.map(({ pet }) => stadiumStats(petBattleStats(pet), pet.food)),
				stadium.pets.map((pet) => stadiumStats(pet.stats, foodOf(pet, now))),
				randomFloat
			);
			const defenders = stadium.pets.map(petName);
			tireDefenders(stadium, battle, now);
			const mine = await tireChallengers(pets, battle, userId, session);
			if (battle.won) {
				await takeOver(stadium, claimant, by, now, session);
				await moveWinnerIn(stadium, mine, battle, userId, now, session);
			} else {
				// A defender without food goes home at once.
				await settleStadium(stadium, now, session);
			}
			const [row] = await PetStadiumBattleModel.create(
				[
					{
						at: now,
						map,
						rounds: battle.rounds.map((round) => ({
							...round,
							challenger: petName(
								pets[round.challenger]?.pet ?? { species: 0 }
							),
							defender: defenders[round.defender] ?? "Pet",
						})),
						userId,
						won: battle.won,
					},
				],
				{ session }
			);
			if (!row) {
				throw new Error("A stadium battle was not written");
			}
			return {
				battleId: row._id,
				guild: claimant.guild?.name ?? null,
				rounds: battle.rounds.length,
				won: battle.won,
			};
		}
	);
	logEvent("info", { action: "pets.stadium_challenge", map, rounds, won });
	if (won) {
		await announce(map, { guild, won: true }, owner, game);
	}
	return battleId;
}

/** The strongest of the challenger's pets that still stand takes the place. */
async function moveWinnerIn(
	stadium: StadiumDoc,
	mine: readonly { food: number; pet: NumberedPet }[],
	{ rounds }: StadiumBattle,
	userId: ObjectId,
	now: Date,
	session: ClientSession
): Promise<void> {
	const standing = mine.slice(rounds.at(-1)?.challenger ?? 0);
	const power = ({ food, pet }: { food: number; pet: NumberedPet }) =>
		petPower(stadiumStats(petBattleStats(pet.pet), food));
	const [best] = [...standing].sort((a, b) => power(b) - power(a));
	if (!best) {
		throw itemNotFound();
	}
	await moveIn(stadium, best.pet, best.food, userId, now, session);
}

const ownPetIn = (stadium: StadiumDoc, userId: ObjectId): StadiumPetRow => {
	const pet = stadium.pets.find((row) => row.userId.equals(userId));
	if (!pet) {
		throw refuse("NO_PET_THERE", "You have no pet in this stadium.");
	}
	return pet;
};

/** Take your pet out of a stadium. What it earned today stays yours. */
export async function callPetBack(
	owner: Owner,
	map: string,
	now = new Date()
): Promise<void> {
	const userId = oid(owner.userId);
	await changeStadium(map, now, async (stadium, session) => {
		const pet = ownPetIn(stadium, userId);
		await sendHome(stadium, (row) => row === pet, now, session);
	});
}

/**
 * Give your pet in a stadium one food, so it can stay longer. Returns how full
 * it is then, and how many of that food are left.
 */
export async function feedStadiumPet(
	owner: Owner,
	map: string,
	food: PetFoodKey,
	now = new Date(),
	game: EventCtx | null = null
): Promise<{ food: number; left: number }> {
	const userId = oid(owner.userId);
	return await changeStadium(map, now, async (stadium, session) => {
		const pet = ownPetIn(stadium, userId);
		const liked = petSpecies(pet.species)?.favourite;
		const after = liked
			? petFoodAfterMeal(foodOf(pet, now), food, liked)
			: null;
		if (after === null) {
			throw refuse("PET_FULL", "Your pet is full.");
		}
		const ref = { id: String(pet.petId), type: "InventoryItem" };
		const via = game ? "in-game" : "applied";
		const left = await eatOne(
			owner,
			food,
			{ event: "used", ref, via },
			session
		);
		pet.food = after;
		pet.foodAt = now;
		pet.homeAt = stadiumHomeAt(pet);
		if (game) {
			await countPetTask(game, "pet_feed");
		} else {
			await countSitePetTask({ now, ref, userId }, "pet_feed", session);
		}
		return { food: after, left };
	});
}
