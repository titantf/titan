// When a pet without an owner turns up on a game server, and which one (#3610).
// A server gets one after some hours of active play (contracts/pets/strays),
// never two at a time. It is a row in the database, so the same pet comes back
// after a crash or a map change, and it ends by the clock here also when the
// game server is gone.
import { petGender } from "@hype/contracts/pets/gender";
import {
	PET_RARITIES,
	type PetRarity,
	petColour,
	petEffect,
	petRarity,
	petSize,
	petSkin,
} from "@hype/contracts/pets/genes";
import { petLevel } from "@hype/contracts/pets/perks";
import { PET_SPECIES, petSpecies } from "@hype/contracts/pets/species";
import {
	hasStrays,
	STRAY_MINUTES,
	STRAY_PLAY_HOURS,
	STRAY_RARITY_ODDS,
	STRAY_RELEASED_ONE_IN,
	STRAY_RETRY_HOURS,
	straySpecies,
} from "@hype/contracts/pets/strays";
import { rollUnusualPet } from "@hype/contracts/pets/unusual-list";
import { unusualGameSpec } from "@hype/contracts/unusual-effect-list";
import {
	BankItemModel,
	type mongoose,
	type PetStray,
	PetStrayClockModel,
	PetStrayModel,
} from "@hype/db";
import { pickWeighted, randomFloat, randomInt } from "@hype/db/lib/fair";
import type { StrayPetView } from "@hype/game-contract";

import { holdFilter } from "../item-gateway-hold";
import type { ClientSession } from "../items";
import { newPet } from "./new-pet";

type ObjectId = mongoose.Types.ObjectId;

export type StrayRow = PetStray & { _id: ObjectId };

/** What holds a released pet until somebody wins it over (../holds.ts). */
export const strayHold = (id: ObjectId) => ({ refId: id, refType: "StrayPet" });

const HOUR_SECONDS = 3600;
/** More players than a server has: its count can't run faster than this. */
const PLAYERS_MAX = 100;
/** Released pets looked at in one turn; one whose owner is gone is skipped. */
const RELEASED_TRIES = 5;

/** The rolls, so a test can set them. */
export interface StrayDraws {
	/** Active seconds until the next one. */
	due: () => number;
	rarity: () => PetRarity;
	/** Is this turn one for a released pet? */
	released: () => boolean;
	/** The effect of an Unusual one. */
	unusual: () => number | undefined;
}

const DRAWS: StrayDraws = {
	due: () =>
		randomInt(
			STRAY_PLAY_HOURS.min * HOUR_SECONDS,
			STRAY_PLAY_HOURS.max * HOUR_SECONDS + 1
		),
	rarity: () => pickWeighted(PET_RARITIES, (name) => STRAY_RARITY_ODDS[name]),
	released: () => randomInt(0, STRAY_RELEASED_ONE_IN) === 0,
	unusual: () => rollUnusualPet(randomFloat),
};

export interface StrayAsk {
	/** Seconds its players were active since the last request, added up. */
	activeSeconds: number;
	map: string;
	mode: string;
	now: Date;
	/** Play on this server earns things: an official one that is not for idling. */
	pays: boolean;
	serverId: ObjectId;
}

/** What the game shows of it; null for a species that is no more. */
function strayView(row: StrayRow, now: Date): StrayPetView | null {
	const { pet } = row;
	const species = petSpecies(pet.species);
	const left = (row.endsAt?.getTime() ?? 0) - now.getTime();
	if (!species || left <= 0) {
		return null;
	}
	const unusual = unusualGameSpec(row.unusual) ?? "";
	return {
		colour: petColour(pet.genes, species),
		effect: unusual ? "" : petEffect(pet.genes),
		gender: petGender(pet),
		id: String(row._id),
		kind: row.kind,
		level: petLevel(pet.xp),
		name: pet.name,
		rarity: row.rarity,
		secondsLeft: Math.ceil(left / 1000),
		size: petSize(pet.genes, species),
		skin: petSkin(pet.genes, species),
		species: species.id,
		unusual,
	};
}

/**
 * Take a pet off its server: a released one waits for another turn, a stray is
 * gone. False when it was not out any more.
 */
export async function endStray(
	{ _id, kind }: Pick<StrayRow, "_id" | "kind">,
	now: Date,
	session: ClientSession
): Promise<boolean> {
	const ended = await PetStrayModel.updateOne(
		{ _id, state: "out" },
		{
			$set:
				kind === "abandoned"
					? { state: "waiting", waitsSince: now }
					: { state: "gone" },
		},
		{ session }
	);
	return ended.modifiedCount === 1;
}

/** The pet that is out on a server, if any. */
export const strayOn = (
	serverId: ObjectId,
	session: ClientSession
): Promise<StrayRow | null> =>
	PetStrayModel.findOne({ serverId, state: "out" }, null, {
		session,
	}).lean<StrayRow>();

/** Add the active play since the last request; true when a pet is due. */
async function isDue(
	{ activeSeconds, now, serverId }: StrayAsk,
	session: ClientSession,
	draws: StrayDraws
): Promise<boolean> {
	const clock = await PetStrayClockModel.findOne({ serverId }, null, {
		session,
	}).lean();
	if (!clock) {
		const first = { askedAt: now, due: draws.due(), seconds: 0, serverId };
		await PetStrayClockModel.create([first], { session });
		return false;
	}
	const passed = Math.max(0, (now.getTime() - clock.askedAt.getTime()) / 1000);
	const played = Math.min(activeSeconds, passed * PLAYERS_MAX);
	const seconds = clock.seconds + played;
	const due = seconds >= clock.due;
	await PetStrayClockModel.updateOne(
		{ serverId },
		{
			$set: due
				? { askedAt: now, due: draws.due(), seconds: 0 }
				: { askedAt: now, seconds },
		},
		{ session }
	);
	return due;
}

/** The next try after a turn without a safe place comes sooner. */
export async function retrySoon(
	serverId: ObjectId,
	session: ClientSession
): Promise<void> {
	await PetStrayClockModel.updateOne(
		{ serverId },
		{ $set: { due: STRAY_RETRY_HOURS * HOUR_SECONDS, seconds: 0 } },
		{ session }
	);
}

/** The released pet that waits longest, or null. */
async function longestWaiting(
	now: Date,
	session: ClientSession
): Promise<StrayRow | null> {
	// One whose server went away while it was out waits again.
	await PetStrayModel.updateMany(
		{ endsAt: { $lt: now }, kind: "abandoned", state: "out" },
		{ $set: { state: "waiting", waitsSince: now } },
		{ session }
	);
	for (let tries = 0; tries < RELEASED_TRIES; tries += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: the next one is read only when this one is gone
		const row = await PetStrayModel.findOne(
			{ "pet.species": { $in: [...PET_SPECIES.keys()] }, state: "waiting" },
			null,
			{ session }
		)
			.sort({ waitsSince: 1 })
			.lean<StrayRow>();
		if (!row) {
			return null;
		}
		// The held copy goes when the account of who released it is deleted.
		if (
			await BankItemModel.exists(holdFilter(strayHold(row._id))).session(
				session
			)
		) {
			return row;
		}
		await PetStrayModel.updateOne(
			{ _id: row._id },
			{ $set: { state: "gone" } },
			{ session }
		);
	}
	return null;
}

/** Odds with only this rarity. */
const only = (rarity: PetRarity) => ({
	Common: 0,
	Epic: 0,
	Legendary: 0,
	Mythic: 0,
	Rare: 0,
	Uncommon: 0,
	[rarity]: 1000,
});

/** A pet nobody had; null when no species of its rarity lives on this map. */
function rollStray(map: string, draws: StrayDraws) {
	const rarity = draws.rarity();
	const kinds = straySpecies(rarity, map);
	const species =
		kinds.length > 0 &&
		petSpecies(pickWeighted(kinds, ({ weight }) => weight).species);
	if (!species) {
		return null;
	}
	const unusual = draws.unusual();
	const pet = newPet(species, only(rarity), unusual !== undefined);
	return {
		kind: "stray" as const,
		pet,
		rarity: petRarity(pet.genes),
		...(unusual === undefined ? {} : { unusual }),
	};
}

/** The pet this server has now, or null. Every request adds up its play. */
export async function nextStray(
	ask: StrayAsk,
	session: ClientSession,
	draws: StrayDraws = DRAWS
): Promise<StrayPetView | null> {
	const { map, now, serverId } = ask;
	const allowed = ask.pays && ask.mode !== "slender" && hasStrays(map);
	const open = await strayOn(serverId, session);
	if (open) {
		const view = allowed ? strayView(open, now) : null;
		if (view) {
			return view;
		}
		await endStray(open, now, session);
	}
	if (!(allowed && (await isDue(ask, session, draws)))) {
		return null;
	}
	const out = {
		endsAt: new Date(now.getTime() + STRAY_MINUTES * 60_000),
		map,
		meals: 0,
		outAt: now,
		serverId,
		state: "out" as const,
	};
	const released = draws.released() ? await longestWaiting(now, session) : null;
	if (released) {
		await PetStrayModel.updateOne(
			{ _id: released._id },
			{ $set: out },
			{ session }
		);
		return strayView({ ...released, ...out }, now);
	}
	const stray = rollStray(map, draws);
	if (!stray) {
		return null;
	}
	const [row] = await PetStrayModel.create([{ ...stray, ...out }], {
		session,
	});
	return row ? strayView(row.toObject<StrayRow>(), now) : null;
}
