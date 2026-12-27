// Pet tasks (#2592): minutes played with a pet, pets fed and eggs hatched
// advance the contract tasks and Campaign challenges that ask for them
// (@hype/contracts/pets/tasks, ./site-tasks.ts). Always in the transaction of
// what the player did, so a double click or a retry counts once.
import { PET_TASK_RULES, type PetTaskCode } from "@hype/contracts/pets/tasks";
import { mongoose } from "@hype/db";

import type { EventCtx } from "../game/core/registry";
import { siteCtxIn } from "../game/core/site-ctx";
import type { Id } from "../inventory/items";
import { countSiteTasks } from "./site-tasks";

const keyOf = (code: PetTaskCode) => `pet:task:${code}`;

/**
 * Count `amount` of `code` for the player of a game event; `countsAt` is when
 * it was done, when the event says so only later.
 */
export const countPetTask = (
	ctx: EventCtx,
	code: PetTaskCode,
	{ amount = 1, countsAt }: { amount?: number; countsAt?: Date } = {}
): Promise<void> =>
	countSiteTasks(ctx, {
		countsAt,
		events: [{ amount, code }],
		keyOf,
		rules: PET_TASK_RULES,
	});

/** Count one `code` for something done on the website with an item of `userId`. */
export async function countSitePetTask(
	{
		now,
		ref,
		userId,
	}: { now?: Date; ref: { id: Id; type: string }; userId: Id },
	code: PetTaskCode,
	session: mongoose.ClientSession
): Promise<void> {
	const id = new mongoose.Types.ObjectId(String(ref.id));
	const ctx = await siteCtxIn(
		{
			ledgerRef: { id, type: ref.type },
			now,
			type: `site.pets.${code}`,
			userId: String(userId),
		},
		session
	);
	if (ctx) {
		await countPetTask(ctx, code);
	}
}
