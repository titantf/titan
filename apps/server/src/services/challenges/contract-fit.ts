// One-time data steps (#1747, #2910, #5206, #5949): put the stored contracts right whose rule
// did not fit their mode or their own words (./contract-fit-data.ts). Nothing is
// deleted, progress is kept and paid rewards stay paid. A player who holds a
// daily contract whose goal or reward changes keeps what they got
// (`PlayerQuest.held`).
//
// To undo: a step's marker in `data_migrations` has the old and the new value of
// every field it changed.
import { mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { keepTerms } from "../progression/quest-admin";
import { questBase } from "../progression/quest-build";
import {
	CONTRACT_FITS,
	CONTRACT_FITS_BOSS_MAPS,
	CONTRACT_FITS_RETIRED_MODES,
	CONTRACT_FITS_ZOMBIE_MOD,
	type ContractFit,
	type FitCollection,
	type FitRow,
} from "./contract-fit-data";
import { ensureModeModules } from "./mode-modules";

type Session = mongoose.ClientSession;
type StoredRow = FitRow & { _id: mongoose.Types.ObjectId };

export const CONTRACT_FIT_MIGRATION_ID = "contracts-fit-modes-1747";
export const RETIRED_MODES_MIGRATION_ID = "contracts-fit-modes-2910";
export const ZOMBIE_MOD_MIGRATION_ID = "contracts-fit-modes-5206";
export const BOSS_MAPS_MIGRATION_ID = "contracts-fit-modes-5949";

/** Each runs once, under its own marker: a new list is a new step. */
const STEPS: readonly { fits: readonly ContractFit[]; id: string }[] = [
	{ fits: CONTRACT_FITS, id: CONTRACT_FIT_MIGRATION_ID },
	{ fits: CONTRACT_FITS_RETIRED_MODES, id: RETIRED_MODES_MIGRATION_ID },
	{ fits: CONTRACT_FITS_ZOMBIE_MOD, id: ZOMBIE_MOD_MIGRATION_ID },
	{ fits: CONTRACT_FITS_BOSS_MAPS, id: BOSS_MAPS_MIGRATION_ID },
];

export interface ContractsFitted {
	changed: {
		after: Partial<FitRow>;
		before: Partial<FitRow>;
		collection: FitCollection;
		id: string;
	}[];
	/** Not in this database, or changed since: these stay as they are. */
	left: string[];
}

interface Marker extends ContractsFitted {
	_id: string;
	at: Date;
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");
const rowsOf = (collection: FitCollection) =>
	mongoose.connection.collection<StoredRow>(collection);

/** The row of a fix, and of a contract's task the copies of its runs too. */
function findRows(
	{ collection, id, where }: ContractFit,
	session: Session
): Promise<StoredRow[]> {
	if (where) {
		return rowsOf(collection).find(where, { session }).toArray();
	}
	const _id = new mongoose.Types.ObjectId(id);
	const copies =
		collection === "contract_tasks" ? [{ "data.templateId": id }] : [];
	return rowsOf(collection)
		.find({ $or: [{ _id }, ...copies] }, { session })
		.toArray();
}

/** Two law modules never have the same code. */
const codeTaken = async (
	{ collection }: ContractFit,
	{ code }: Partial<FitRow>,
	session: Session
) =>
	collection === "law_modules" &&
	(await rowsOf(collection).findOne({ code }, { session })) !== null;

/**
 * References are ids in the database. The list of fixes has them as text, or
 * the code of a goal of one mode (./mode-modules.ts); null when that is absent.
 */
async function stored(
	{ lawModuleId, ...patch }: Partial<FitRow>,
	session: Session
): Promise<Partial<FitRow> | null> {
	if (lawModuleId === undefined) {
		return patch;
	}
	const ref = String(lawModuleId);
	if (mongoose.isObjectIdOrHexString(ref)) {
		return { ...patch, lawModuleId: new mongoose.Types.ObjectId(ref) };
	}
	const goal = await rowsOf("law_modules").findOne({ code: ref }, { session });
	return goal && { ...patch, lawModuleId: goal._id };
}

async function runOnce(
	step: (typeof STEPS)[number],
	now: Date,
	session: Session
): Promise<ContractsFitted | null> {
	const ran = await markers().findOne({ _id: step.id }, { session });
	if (ran) {
		return null;
	}
	const result: ContractsFitted = { changed: [], left: [] };
	for (const fit of step.fits) {
		const { collection, id } = fit;
		// biome-ignore lint/performance/noAwaitInLoops: one transaction runs one query at a time
		const rows = await findRows(fit, session);
		if (rows.length === 0) {
			result.left.push(id);
		}
		for (const row of rows) {
			const change = fit.change(row);
			// biome-ignore lint/performance/noAwaitInLoops: one transaction runs one query at a time
			const free = change && !(await codeTaken(fit, change, session));
			const after = free ? await stored(change, session) : null;
			if (!after) {
				result.left.push(String(row._id));
				continue;
			}
			if ("points" in after || "reward" in after) {
				await keepTerms(await questBase(id, session), session);
			}
			await rowsOf(collection).updateOne(
				{ _id: row._id },
				{
					$set: {
						...after,
						// the import of the old site's list leaves it alone from now on
						...(collection === "quests" && { editedAt: now }),
						updatedAt: now,
					},
				},
				{ session }
			);
			const before = Object.fromEntries(
				Object.keys(after).map((field) => [field, row[field]])
			);
			result.changed.push({ after, before, collection, id: String(row._id) });
		}
	}
	await markers().insertOne({ _id: step.id, at: now, ...result }, { session });
	return result;
}

async function runStep(
	step: (typeof STEPS)[number],
	now: Date
): Promise<ContractsFitted | null> {
	try {
		return await withTransaction((session) => runOnce(step, now, session));
	} catch (error) {
		// Another replica wrote the marker first.
		if (isDuplicateKeyError(error)) {
			return null;
		}
		throw error;
	}
}

/** Runs each step once; null when the markers say they all ran already. */
export async function fitContractsOnce(
	now = new Date()
): Promise<ContractsFitted | null> {
	await ensureModeModules();
	const done: ContractsFitted[] = [];
	for (const step of STEPS) {
		// biome-ignore lint/performance/noAwaitInLoops: a later step sees what an earlier one wrote
		const result = await runStep(step, now);
		if (result) {
			done.push(result);
		}
	}
	return done.length === 0
		? null
		: {
				changed: done.flatMap((result) => result.changed),
				left: done.flatMap((result) => result.left),
			};
}
