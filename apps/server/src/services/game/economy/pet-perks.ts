// What the worn pet of a player gives right now (#1608), asked wherever a
// reward it raises is given: XP (./index.ts), credits (../core/play-credits.ts),
// contract progress, the play timer (./pet-luck.ts) and presents
// (./pet-present.ts). `cash` is done by the game itself.
//
// Never while AFK: ./pet-playtime.ts notes when a player last played with a
// pet and takes the note away once they are AFK. No fresh note, no perk. The
// game sends playtime about every 15 seconds. The note names the pet, so one
// put on just before a reward gives nothing until it was played with.
import { petHunger } from "@hype/contracts/pets/care";
import type { PetPerk } from "@hype/contracts/pets/genes";
import { petLevel, petPerks } from "@hype/contracts/pets/perks";
import {
	GamePlayerStateModel,
	InventoryItemModel,
	ProfileModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";

import { linkedPreset } from "../../inventory/loadout-servers";
import { activeLoadoutPreset } from "../../inventory/name-tags";
import { PET_ROW_FIELDS, type PetRow } from "../../inventory/pets/views";
import { livePets, shownPets } from "../../inventory/pets/worn";
import { type EarlyRead, earlyAnswer } from "../core/early-reads";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";

/** How long one report of active play counts. */
export const PET_ACTIVE_MS = 60_000;

/** Tenths of a percent in the whole. */
const WHOLE = 1000;

type WornCtx = Pick<EventCtx, "early" | "profile" | "server" | "session">;

type PetsByClass = Map<number, ObjectId>;

/** The pets shown for this profile on this server. */
const petsOf = (
	userId: ObjectId,
	profile: { gameSettings?: unknown; serverPresets?: unknown } | null,
	server: EventCtx["server"],
	session?: EventCtx["session"]
): Promise<PetsByClass> =>
	shownPets(
		userId,
		// A preset tied to this server (#169) is the one they wear here.
		linkedPreset(profile, server) ?? activeLoadoutPreset(profile?.gameSettings),
		session
	);

/** The pets of the event's own player, read before the transaction (#1459). */
export const earlyPets: EarlyRead<PetsByClass | undefined> = {
	load: async ({ profile, server, userId }) =>
		profile && userId ? await petsOf(userId, profile, server) : undefined,
};

/** The pets `userId` wears on this server, by class (0 is every class). */
async function petsHere(ctx: WornCtx, userId: ObjectId): Promise<PetsByClass> {
	// The event's own player was read just before its transaction, as for the
	// items they wear (./item-play.ts); a reward for another player reads theirs.
	const own =
		ctx.profile && String(ctx.profile.userId) === String(userId)
			? ctx.profile
			: null;
	const early = own ? earlyAnswer(ctx, earlyPets) : undefined;
	if (early) {
		return early;
	}
	const profile =
		own ??
		(await ProfileModel.findOne(
			{ userId },
			{ "gameSettings.loadoutPreset": 1, serverPresets: 1 },
			{ session: ctx.session }
		).lean());
	return await petsOf(userId, profile, ctx.server, ctx.session);
}

const petRow = async (
	ctx: WornCtx,
	userId: ObjectId,
	id: ObjectId
): Promise<PetRow | null> =>
	await InventoryItemModel.findOne(
		livePets({ _id: id, userId }),
		PET_ROW_FIELDS,
		{ session: ctx.session }
	).lean<PetRow>();

/** The pet `userId` wears on this server as this class (1 to 9), or null. */
export async function wornPet(
	ctx: WornCtx,
	userId: ObjectId,
	classType: number | null
): Promise<PetRow | null> {
	const pets = await petsHere(ctx, userId);
	const id = pets.get(classType ?? 0) ?? pets.get(0);
	return id ? await petRow(ctx, userId, id) : null;
}

/** A perk of this pet at its level and hunger, in tenths of a percent. */
export const perkOf = (
	pet: Pick<PetRow["pet"], "food" | "genes" | "xp">,
	perk: PetPerk
): number =>
	petPerks(pet.genes, petLevel(pet.xp), petHunger(pet.food))[perk] ?? 0;

async function steamIdOf(
	ctx: EventCtx,
	userId: ObjectId
): Promise<string | null> {
	if (ctx.steamId && String(ctx.userId) === String(userId)) {
		return ctx.steamId;
	}
	const profile = await ProfileModel.findOne(
		{ userId },
		{ steamId: 1 },
		{ session: ctx.session }
	).lean<{ steamId?: string }>();
	return profile?.steamId ?? null;
}

/** The pet this player played with, not AFK, when the event happened. */
async function playedWith(
	ctx: EventCtx,
	userId: ObjectId
): Promise<string | null> {
	const steamId = await steamIdOf(ctx, userId);
	if (!steamId) {
		return null;
	}
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ "accrual.petActiveAt": 1, "accrual.petActiveId": 1 },
		{ session: ctx.session }
	).lean<{ accrual?: { petActiveAt?: number; petActiveId?: string } }>();
	const { petActiveAt: at, petActiveId = null } = state?.accrual ?? {};
	return at !== undefined &&
		Math.abs(ctx.occurredAt.getTime() - at) <= PET_ACTIVE_MS
		? petActiveId
		: null;
}

/**
 * What the worn pet of `userId` adds to one kind of reward, in tenths of a
 * percent. 0 without a pet, while AFK, and for what is claimed on the website.
 */
export async function petTenths(
	ctx: EventCtx,
	userId: ObjectId | null,
	perk: PetPerk
): Promise<number> {
	if (!userId || ctx.origin === "site") {
		return 0;
	}
	const petId = await playedWith(ctx, userId);
	if (!petId) {
		return 0;
	}
	// The event does not say the class: any pet they still wear here will do.
	const pets = await petsHere(ctx, userId);
	const id = [...pets.values()].find((one) => String(one) === petId);
	const row = id ? await petRow(ctx, userId, id) : null;
	return row ? perkOf(row.pet, perk) : 0;
}

/**
 * The extra of a small whole number: its share, and for the part that is less
 * than one, that chance of one more. So 1 with 5 % gives 1 more in 1 of 20.
 */
export function petExtra(n: number, tenths: number, roll = randomInt): number {
	if (!(n > 0 && tenths > 0)) {
		return 0;
	}
	const share = n * tenths;
	const part = share % WHOLE;
	const more = part > 0 && roll(0, WHOLE) < part ? 1 : 0;
	return Math.floor(share / WHOLE) + more;
}
