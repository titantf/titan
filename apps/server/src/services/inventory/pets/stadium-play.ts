// What a stadium's holder has of playing on its map (#6994): who holds which
// one, read for every report of play, and the food their play gives the pets.
import { PET_FOOD_MAX } from "@hype/contracts/pets/care";
import { STADIUM_PLAY } from "@hype/contracts/pets/stadium-play";
import { STADIUM, stadiumHomeAt } from "@hype/contracts/pets/stadiums";
import { GuildMemberModel, type mongoose, PetStadiumModel } from "@hype/db";
import { outsideTransaction, withTransaction } from "@hype/db/lib/tx";

import { countPlay, type PlayClock } from "../../game/economy/play-clock";
import type { ClientSession } from "../items";
import {
	foodOf,
	guildKey,
	playerKey,
	type StadiumDoc,
	type StadiumPetRow,
	saveStadium,
	settleStadium,
	takeStadium,
} from "./stadium-state";
import { present } from "./stadium-views";

type ObjectId = mongoose.Types.ObjectId;

/** A new holder has the bonus after this long at the latest, an old one no more. */
const HOLDERS_MS = 30_000;
const FOOD_MS = STADIUM.foodMinutes * 60_000;
const FEED_SECONDS = STADIUM_PLAY.feedMinutes * 60;

type Holders = ReadonlyMap<string, string>;

let kept: { at: number; holders: Promise<Holders> } | null = null;

/** Forget who holds what, for a test. */
export function clearStadiumHolders(): void {
	kept = null;
}

async function readHolders(now: Date): Promise<Holders> {
	const held = await PetStadiumModel.find(
		{ holder: { $type: "string" } },
		{ holder: 1, map: 1, "pets.homeAt": 1 }
	).lean<(Pick<StadiumDoc, "map" | "pets"> & { holder: string })[]>();
	return new Map(
		held
			.filter((doc) => present(doc, now).length > 0)
			.map(({ holder, map }) => [map, holder])
	);
}

/**
 * The holder's key of every held stadium by its map. Every report of play asks
 * for it, so it is kept for a moment, and read outside their transactions.
 */
export async function stadiumHolders(now: Date): Promise<Holders> {
	if (!kept || Math.abs(now.getTime() - kept.at) >= HOLDERS_MS) {
		const holders = outsideTransaction(async () => await readHolders(now));
		const reading = { at: now.getTime(), holders };
		kept = reading;
		holders.catch(() => {
			if (kept === reading) {
				kept = null;
			}
		});
	}
	return await kept.holders;
}

/** Is this holder the player, or the guild they are in? */
export async function isStadiumHolder(
	holder: string,
	userId: ObjectId,
	session: ClientSession
): Promise<boolean> {
	if (holder === playerKey(userId)) {
		return true;
	}
	if (!holder.startsWith(guildKey(""))) {
		return false;
	}
	const member = await GuildMemberModel.findOne(
		{ userId },
		{ guildId: 1 },
		{ session }
	).lean<{ guildId: ObjectId }>();
	return member !== null && guildKey(member.guildId) === holder;
}

/** One pet after `meals` food; the minutes towards its next hunger stay. */
function feed(pet: StadiumPetRow, meals: number, now: Date): void {
	const gone = Math.floor(
		Math.max(0, now.getTime() - pet.foodAt.getTime()) / FOOD_MS
	);
	pet.food = Math.min(PET_FOOD_MAX, foodOf(pet, now) + meals);
	pet.foodAt = new Date(pet.foodAt.getTime() + gone * FOOD_MS);
	pet.homeAt = stadiumHomeAt(pet);
}

/**
 * Count `active` seconds that somebody of its holder played on the map just now.
 * Two who play at once count once (the clock), and each full half hour of it is
 * 1 food for every pet inside.
 */
export async function feedByPlay(
	map: string,
	active: number,
	now: Date
): Promise<void> {
	await withTransaction(async (session) => {
		const stadium: (StadiumDoc & { play?: Partial<PlayClock> }) | null =
			await takeStadium(map, session);
		if (!stadium?.holder) {
			return;
		}
		await settleStadium(stadium, now, session);
		const { seconds, until } = countPlay(
			{
				seconds: stadium.play?.seconds ?? 0,
				until: stadium.play?.until ?? 0,
			},
			{
				active,
				now,
				window: { from: new Date(now.getTime() - active * 1000), to: now },
			}
		);
		const meals = Math.floor(seconds / FEED_SECONDS);
		for (const pet of meals > 0 ? stadium.pets : []) {
			feed(pet, meals, now);
		}
		await saveStadium(stadium, session);
		await PetStadiumModel.updateOne(
			{ _id: stadium._id },
			{ $set: { play: { seconds: seconds % FEED_SECONDS, until } } },
			{ session }
		);
	});
}
