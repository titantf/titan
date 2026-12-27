// The `workshop-publish` job (#679): works off the rows ./request wrote, one
// at a time, and keeps each step's state for staff. A step is run until it
// is done; one that waits or fails leaves the others that do not need it to
// go on. After MAX_ATTEMPTS failures, or one that only staff can fix, the
// row stops until a moderator presses Retry.
import { DomainError } from "@hype/contracts/errors";
import type { ShopCurrency } from "@hype/contracts/shop-currency";
import {
	WORKSHOP_PUBLISH_STEP_LABEL,
	WORKSHOP_PUBLISH_STEPS,
	type WorkshopPublishState,
	type WorkshopPublishStepId,
	type WorkshopPublishStepView,
	type WorkshopPublishView,
} from "@hype/contracts/workshop-publish";
import {
	WorkshopPublishModel,
	type WorkshopPublishRow,
	type WorkshopPublishStep,
} from "@hype/db";

import type { JobContext } from "../../../jobs/types";
import { packFiles } from "../../content/patch";
import { NO_FILES, rowFiles } from "./row-files";
import {
	checkStep,
	done,
	FOR_SALE,
	fastdlStep,
	launcherStep,
	type PublishRun,
	type PublishStep,
	serversStep,
	shopStep,
} from "./steps";
import { LAUNCHER_PACK, PublishRefused, PublishWait } from "./targets";
import { undoFastdl, undoLauncher, undoServers, undoShop } from "./undo";

const BATCH = 25;
const MAX_ATTEMPTS = 5;
const MESSAGE_MAX = 400;

interface Planned {
	after: readonly WorkshopPublishStepId[];
	id: WorkshopPublishStepId;
	step: PublishStep;
}

/** Players are sent to a file only once it is there, and buy it last. */
const PUBLISH: readonly Planned[] = [
	{ after: [], id: "check", step: checkStep },
	{ after: ["check"], id: "fastdl", step: fastdlStep },
	{ after: ["fastdl"], id: "servers", step: serversStep },
	{ after: ["check"], id: "launcher", step: launcherStep },
	{ after: ["servers", "launcher"], id: "shop", step: shopStep },
];

/** Not sold first, then out of the lists that name the files, then the files. */
const UNDO: readonly Planned[] = [
	{
		after: [],
		id: "check",
		step: () =>
			Promise.resolve(done("The submission or its file was removed.")),
	},
	{ after: [], id: "shop", step: undoShop },
	{ after: [], id: "launcher", step: undoLauncher },
	{ after: [], id: "servers", step: undoServers },
	{ after: ["servers"], id: "fastdl", step: undoFastdl },
];

/** A newer accept, removal or retry took the row over. */
class Superseded extends Error {
	override name = "Superseded";
}

type JobNotes = Pick<JobContext, "alert" | "log" | "signal">;

const settled = (state: WorkshopPublishState): boolean =>
	state === "done" || state === "skipped";

function runOf(row: WorkshopPublishRow): PublishRun {
	const run: PublishRun = {
		row,
		async save(set) {
			const next = await WorkshopPublishModel.findOneAndUpdate(
				{ _id: row._id, requestedAt: row.requestedAt },
				{ $set: set },
				{ returnDocument: "after" }
			).lean<WorkshopPublishRow>();
			if (!next) {
				throw new Superseded();
			}
			run.row = next;
		},
	};
	return run;
}

interface Outcome {
	currency?: ShopCurrency;
	message: string;
	price?: number;
	/** Only staff can fix it. */
	refused: boolean;
	state: WorkshopPublishState;
}

async function attempt(run: PublishRun, step: PublishStep): Promise<Outcome> {
	try {
		return { ...(await step(run)), refused: false };
	} catch (error) {
		if (error instanceof Superseded) {
			throw error;
		}
		const message = (
			error instanceof Error ? error.message : String(error)
		).slice(0, MESSAGE_MAX);
		if (error instanceof PublishWait) {
			return { message, refused: false, state: "waiting" };
		}
		return {
			message,
			refused: error instanceof PublishRefused,
			state: "failed",
		};
	}
}

/** Runs one step and keeps how it went. */
async function workStep(
	run: PublishRun,
	id: WorkshopPublishStepId,
	step: PublishStep
): Promise<Outcome> {
	// The page shows a spinner here. After a crash the step is still not
	// settled, so the next run does it again.
	await run.save({
		[`steps.${id}`]: {
			at: new Date(),
			currency: null,
			message: "",
			price: null,
			state: "running",
		},
	});
	const outcome = await attempt(run, step);
	await run.save({
		[`steps.${id}`]: {
			at: new Date(),
			currency: outcome.currency ?? null,
			message: outcome.message,
			price: outcome.price ?? null,
			state: outcome.state,
		},
	});
	return outcome;
}

type RowResult = "finished" | "gaveUp" | "open";

/** Nothing sent yet: staff may have added the file by hand since the check. */
const checksAgain = (row: WorkshopPublishRow): boolean =>
	row.wanted !== "removed" &&
	row.path !== "" &&
	!(row.fastdlAt || row.launcherAt);

/** One pass over a row's unfinished steps. */
async function workOff(
	first: WorkshopPublishRow,
	notes: JobNotes
): Promise<RowResult> {
	const run = runOf(first);
	const removing = first.wanted === "removed";
	const failures: string[] = [];
	let refused = false;
	const recheck = checksAgain(first);
	for (const { after, id, step } of removing ? UNDO : PUBLISH) {
		const { steps } = run.row;
		const ready = after.every((need) => settled(steps[need].state));
		const over = settled(steps[id].state) && !(recheck && id === "check");
		if (over || !ready) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: the steps build on each other
		const outcome = await workStep(run, id, step);
		if (outcome.state === "failed") {
			failures.push(`${WORKSHOP_PUBLISH_STEP_LABEL[id]}: ${outcome.message}`);
			refused ||= outcome.refused;
		}
	}
	const { attempts, steps } = run.row;
	const finished = WORKSHOP_PUBLISH_STEPS.every((id) =>
		settled(steps[id].state)
	);
	const tries = failures.length > 0 ? attempts + 1 : attempts;
	const gaveUp = refused || tries >= MAX_ATTEMPTS;
	await run.save({
		attempts: finished ? 0 : tries,
		checkedAt: new Date(),
		open: !(finished || gaveUp),
		...(finished && removing ? NO_FILES : {}),
	});
	if (gaveUp && failures.length > 0) {
		await notes.alert(
			"publish-failed",
			"An accepted Workshop item could not be published or taken out: its page shows the step, with Retry.",
			{ failures, submissionId: String(first.submissionId) }
		);
	}
	if (finished) {
		return "finished";
	}
	return gaveUp ? "gaveUp" : "open";
}

/**
 * A pack published again by hand replaces the whole list. Items this job had
 * put in it go back in: their launcher step is due again.
 */
async function reopenDropped(): Promise<number> {
	const rows = await WorkshopPublishModel.find(
		{
			open: false,
			packOwned: true,
			"steps.launcher.state": "done",
			wanted: "published",
		},
		{ packOwned: 1, path: 1, sha256: 1, texture: 1 }
	).lean<
		Pick<
			WorkshopPublishRow,
			"_id" | "packOwned" | "path" | "sha256" | "texture"
		>[]
	>();
	const files = rows.length > 0 ? await packFiles(LAUNCHER_PACK) : null;
	if (!files) {
		return 0;
	}
	const listed = new Set(files.map((file) => file.path.toLowerCase()));
	const lost = rows.filter((row) =>
		rowFiles(row).some(({ path }) => !listed.has(path.toLowerCase()))
	);
	if (lost.length === 0) {
		return 0;
	}
	const reopened = await WorkshopPublishModel.updateMany(
		{
			_id: { $in: lost.map((row) => row._id) },
			open: false,
			wanted: "published",
		},
		{ $set: { open: true, "steps.launcher.state": "pending" } }
	);
	return reopened.modifiedCount;
}

export async function runWorkshopPublishes(notes: JobNotes) {
	const reopened = await reopenDropped();
	const rows = await WorkshopPublishModel.find({ open: true })
		.sort({ checkedAt: 1 })
		.limit(BATCH)
		.lean<WorkshopPublishRow[]>();
	const counts = { finished: 0, gaveUp: 0, open: 0, reopened, superseded: 0 };
	for (const row of rows) {
		if (notes.signal.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one item at a time (pack and buckets)
			counts[await workOff(row, notes)] += 1;
		} catch (error) {
			if (!(error instanceof Superseded)) {
				throw error;
			}
			counts.superseded += 1;
		}
	}
	return counts;
}

/* ---------------------------------- staff --------------------------------- */

const isStuck = (row: WorkshopPublishRow): boolean =>
	WORKSHOP_PUBLISH_STEPS.some((id) =>
		["failed", "waiting"].includes(row.steps[id].state)
	);

/** Rows from before #1114 have the price in the sentence. */
const OLD_PRICE = /^For sale at (\d+)\.(\d\d) /;

function stepView(
	id: WorkshopPublishStepId,
	{ at, currency, message, price, state }: WorkshopPublishStep
): WorkshopPublishStepView {
	const old = OLD_PRICE.exec(message);
	const amount = old ? Number(`${old[1]}${old[2]}`) : price;
	return {
		at: at?.toISOString() ?? null,
		id,
		message: old ? FOR_SALE : message,
		price: amount ? { amount, currency: currency ?? "credits" } : null,
		state,
	};
}

function toView(row: WorkshopPublishRow | null): WorkshopPublishView {
	if (!row) {
		return {
			canRetry: false,
			exists: false,
			removing: false,
			running: false,
			steps: [],
		};
	}
	return {
		canRetry: isStuck(row),
		exists: true,
		removing: row.wanted === "removed",
		running: row.open,
		steps: WORKSHOP_PUBLISH_STEPS.map((id) => stepView(id, row.steps[id])),
	};
}

const rowOf = (submissionId: string) =>
	WorkshopPublishModel.findOne({ submissionId }).lean<WorkshopPublishRow>();

/** GET /workshop/submissions/:id/publish */
export async function getPublish(
	submissionId: string
): Promise<WorkshopPublishView> {
	return toView(await rowOf(submissionId));
}

/**
 * POST /workshop/submissions/:id/publish/retry: the steps that failed or
 * wait are due again now; finished ones stay finished.
 */
export async function retryPublish(
	submissionId: string
): Promise<WorkshopPublishView> {
	const row = await rowOf(submissionId);
	if (!(row && isStuck(row))) {
		throw new DomainError(
			409,
			"NOTHING_TO_RETRY",
			"No step of this item failed or waits."
		);
	}
	const again = Object.fromEntries(
		WORKSHOP_PUBLISH_STEPS.filter((id) => !settled(row.steps[id].state)).map(
			(id) => [`steps.${id}`, { at: null, message: "", state: "pending" }]
		)
	);
	await WorkshopPublishModel.updateOne(
		{ _id: row._id, requestedAt: row.requestedAt },
		{ $set: { ...again, attempts: 0, open: true, requestedAt: new Date() } }
	);
	return await getPublish(submissionId);
}
