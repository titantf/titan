// Pets that leave a stadium because their owner goes (#3613): out of the guild,
// or off the site. What they earned until then stays theirs.
import { type mongoose, PetStadiumModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { ClientSession } from "../items";
import {
	guildKey,
	type StadiumPetRow,
	saveStadium,
	sendHome,
	settleStadium,
	takeStadium,
} from "./stadium-state";

type ObjectId = mongoose.Types.ObjectId;

/** Send some pets home from every stadium that matches. */
async function leaveStadiums(
	filter: Record<string, unknown>,
	leaves: (pet: StadiumPetRow) => boolean,
	session: ClientSession
): Promise<void> {
	const now = new Date();
	const rows = await PetStadiumModel.find(filter, { map: 1 }, { session })
		.sort({ map: 1 })
		.lean<{ map: string }[]>();
	for (const { map } of rows) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one stadium at a time
		const stadium = await takeStadium(map, session);
		if (stadium) {
			await settleStadium(stadium, now, session);
			await sendHome(stadium, leaves, now, session);
			await saveStadium(stadium, session);
		}
	}
}

/** A member leaves: their pets come home, those of the others stay. */
export const memberLeavesStadiums = (
	guildId: ObjectId,
	userId: ObjectId,
	session: ClientSession
): Promise<void> =>
	leaveStadiums(
		{ holder: guildKey(guildId), "pets.userId": userId },
		(pet) => pet.userId.equals(userId),
		session
	);

/** A guild is gone: its stadiums are free and every pet comes home. */
export const guildLeavesStadiums = (
	guildId: ObjectId,
	session: ClientSession
): Promise<void> =>
	leaveStadiums({ holder: guildKey(guildId) }, () => true, session);

/** An account is deleted: its pets leave every stadium. */
export const playerLeavesStadiums = (userId: ObjectId): Promise<void> =>
	withTransaction((session) =>
		leaveStadiums(
			{ "pets.userId": userId },
			(pet) => pet.userId.equals(userId),
			session
		)
	);
