// The bench: start an unopened set, pour copies in, complete it, abandon it.
// Every step is one transaction; the server decides what moves:
// - start consumes the set row and opens a run (one per target and rarity,
//   at most `maxActive`, serialized per player by the bench lock);
// - add destroys exactly the copies it counts, in the same transaction as the
//   progress increase (a copy listed or traded meanwhile aborts and retries);
// - complete closes the run once (conditional on status and fill) and grants
//   one copy of the target in the set's rarity (variant found or created once);
// - abandon closes the run; progress and the set are gone (decided: a set
//   that could be returned would be free storage that dodges market caps).

import type {
	ChemistryAddResult,
	ChemistryCompleteResult,
	ChemistryProgressView,
} from "@hype/contracts/chemistry";
import {
	CHEMISTRY_RULES,
	CHEMISTRY_SET_TYPE,
} from "@hype/contracts/chemistry-rules";
import { isCraftedQuality } from "@hype/contracts/items";
import {
	ChemistryBenchModel,
	ChemistrySetProgressModel,
	StoreItemModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import type {
	ClientSession,
	Id,
	Owner,
	StoreItemDoc,
} from "../inventory/items";
import { loadOwned } from "../inventory/items";
import {
	DefinitionRaceError,
	findOrCreateVariant,
} from "../inventory/variants";
import { pickCopies } from "./copies";
import { ChemistryError, setNotFound } from "./errors";
import { destroyRows, grantOne } from "./movement";
import { recipeOfSet } from "./recipes";
import type { ProgressDoc } from "./views";
import { toCraftView, toProgressView } from "./views";

/**
 * Write the player's bench row first, so concurrent starts of one player
 * conflict and run one after another (the "at most N" count stays exact).
 */
async function lockBench(owner: Owner, session: ClientSession) {
	try {
		await ChemistryBenchModel.updateOne(
			{ userId: owner.userId },
			{ $currentDate: { lockedAt: true } },
			{ session, upsert: true }
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw new DefinitionRaceError("Concurrent bench create; retrying", {
				cause: error,
			});
		}
		throw error;
	}
}

/** The player's active run `id` (404 otherwise). */
async function loadActive(
	owner: Owner,
	id: Id,
	session: ClientSession
): Promise<ProgressDoc> {
	const run = await ChemistrySetProgressModel.findOne(
		{ _id: id, userId: owner.userId },
		null,
		{ session }
	).lean<ProgressDoc>();
	if (!run) {
		throw setNotFound();
	}
	if (run.status !== "active") {
		throw new ChemistryError(
			409,
			"CHEMISTRY_SET_ENDED",
			`This set is already ${run.status}.`
		);
	}
	return run;
}

/**
 * Every start of one player writes the same bench row, so starts sent
 * together queue up as write conflicts: retry more often than the default 5
 * so the last of them still gets its real answer (started, too many, already
 * running) instead of a conflict error.
 */
const BENCH_TX = { maxRetries: 10 };

/** POST /api/chemistry/sets: open an unopened set onto the bench. */
export function startSet(
	owner: Owner,
	inventoryId: Id
): Promise<ChemistryProgressView> {
	return withTransaction(async (session) => {
		await lockBench(owner, session);
		const { item, row } = await loadOwned(owner, inventoryId, session);
		const recipe =
			item.type === CHEMISTRY_SET_TYPE
				? await recipeOfSet(item._id, session)
				: null;
		if (!recipe) {
			throw new ChemistryError(
				400,
				"NOT_A_CHEMISTRY_SET",
				"This item is not a Chemistry Set."
			);
		}
		const active = await ChemistrySetProgressModel.countDocuments(
			{ status: "active", userId: owner.userId },
			{ session }
		);
		if (active >= CHEMISTRY_RULES.maxActive) {
			throw new ChemistryError(
				409,
				"CHEMISTRY_TOO_MANY_ACTIVE",
				`You can run at most ${CHEMISTRY_RULES.maxActive} Chemistry Sets at once. Complete or abandon one first.`
			);
		}
		const same = await ChemistrySetProgressModel.exists({
			rarity: recipe.rarity,
			status: "active",
			targetItemId: recipe.targetItemId,
			userId: owner.userId,
		}).session(session);
		if (same) {
			throw new ChemistryError(
				409,
				"CHEMISTRY_ALREADY_ACTIVE",
				"You already have this set running. Complete or abandon it first."
			);
		}
		await destroyRows(owner, item._id, [row._id], "chemistry.start", session);
		const [run] = await ChemistrySetProgressModel.create(
			[
				{
					added: 0,
					needed: recipe.copiesNeeded,
					rarity: recipe.rarity,
					recipeId: recipe._id,
					setInventoryId: row._id,
					setItemId: item._id,
					steamId: owner.steamId,
					targetItemId: recipe.targetItemId,
					userId: owner.userId,
				},
			],
			{ session }
		);
		return toProgressView(owner, run?.toObject() as ProgressDoc, session);
	}, BENCH_TX);
}

/**
 * POST /api/chemistry/sets/:id/copies: pour up to `count` copies in (never
 * past the set's need). The copies are destroyed in the same transaction as
 * the progress increase; nothing comes back out.
 */
export function addCopies(
	owner: Owner,
	id: Id,
	count: number,
	includeProtected: boolean
): Promise<ChemistryAddResult> {
	if (
		!Number.isSafeInteger(count) ||
		count < 1 ||
		count > CHEMISTRY_RULES.maxAddPerRequest
	) {
		return Promise.reject(
			new ChemistryError(400, "INVALID_COUNT", "Invalid number of copies.")
		);
	}
	return withTransaction(async (session) => {
		const run = await loadActive(owner, id, session);
		const room = run.needed - run.added;
		if (room <= 0) {
			throw new ChemistryError(
				409,
				"CHEMISTRY_OVERFILL",
				"This set is full. Complete it to get your item."
			);
		}
		const rows = await pickCopies(
			owner,
			run.targetItemId as Id,
			Math.min(count, room),
			includeProtected,
			session
		);
		if (rows.length === 0) {
			throw new ChemistryError(
				409,
				"CHEMISTRY_NOT_ENOUGH_COPIES",
				includeProtected
					? "You own no copies of this item."
					: "You own no plain copies of this item. Favourited copies and the copy you have equipped are only added when you pick them."
			);
		}
		await destroyRows(
			owner,
			run.targetItemId as Id,
			rows,
			"chemistry.add",
			session
		);
		const updated = await ChemistrySetProgressModel.findOneAndUpdate(
			{ _id: run._id, added: run.added, status: "active" },
			{ $inc: { added: rows.length } },
			{ returnDocument: "after", session }
		).lean<ProgressDoc>();
		if (!updated) {
			throw new DefinitionRaceError("Set progress moved; retrying");
		}
		return {
			added: rows.length,
			progress: await toProgressView(owner, updated, session),
		};
	});
}

/**
 * POST /api/chemistry/sets/:id/complete: close a full run once and grant one
 * copy of the target in the set's rarity.
 */
export function completeSet(
	owner: Owner,
	id: Id
): Promise<ChemistryCompleteResult> {
	return withTransaction(async (session) => {
		const run = await loadActive(owner, id, session);
		if (run.added < run.needed) {
			throw new ChemistryError(
				409,
				"CHEMISTRY_NOT_FULL",
				`This set needs ${run.needed - run.added} more copies.`
			);
		}
		const closed = await ChemistrySetProgressModel.findOneAndUpdate(
			{
				_id: run._id,
				added: { $gte: run.needed },
				status: "active",
				userId: owner.userId,
			},
			{ $set: { completedAt: new Date(), status: "completed" } },
			{ returnDocument: "after", session }
		).lean<ProgressDoc>();
		if (!closed) {
			throw new DefinitionRaceError("Set run moved; retrying");
		}
		const base = await StoreItemModel.findById(run.targetItemId, null, {
			session,
		}).lean<StoreItemDoc>();
		if (!(base && isCraftedQuality(run.rarity))) {
			throw new Error(`Chemistry: run ${String(run._id)} has no valid target`);
		}
		const { variant } = await findOrCreateVariant(base, run.rarity, session);
		const inventoryId = await grantOne(
			owner,
			variant._id,
			"chemistry.craft",
			session
		);
		await ChemistrySetProgressModel.updateOne(
			{ _id: run._id },
			{ $set: { craftedInventoryId: inventoryId, craftedItemId: variant._id } },
			{ session }
		);
		const defs = new Map([
			[String(base._id), base],
			[String(variant._id), variant],
		]);
		return {
			craft: toCraftView({ ...closed, craftedItemId: variant._id }, defs),
			inventoryId,
		};
	});
}

/** POST /api/chemistry/sets/:id/abandon: progress and the set are lost. */
export function abandonSet(
	owner: Owner,
	id: Id
): Promise<{ abandoned: true; id: string }> {
	return withTransaction(async (session) => {
		const run = await loadActive(owner, id, session);
		const res = await ChemistrySetProgressModel.updateOne(
			{ _id: run._id, status: "active", userId: owner.userId },
			{ $set: { abandonedAt: new Date(), status: "abandoned" } },
			{ session }
		);
		if (res.modifiedCount !== 1) {
			throw new DefinitionRaceError("Set run moved; retrying");
		}
		return { abandoned: true as const, id: String(run._id) };
	});
}
