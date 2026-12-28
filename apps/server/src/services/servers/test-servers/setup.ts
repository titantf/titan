// The `test-server-setup` job (titantf/titan#667): works off the test servers
// staff made, reset or set up again. A setup takes minutes and has to outlive
// a deploy, so each step is kept in the row and may be done twice:
// wiping -> waiting (TF2 downloads and runs once) -> installing -> restarting
// -> ready. A server that is no closed test server is refused before each step.
import {
	TEST_SETUP_STATES,
	type TestSetupState,
} from "@hype/contracts/staff-test-servers";
import { TestServerModel, type TestServerRow } from "@hype/db";

import type { JobContext } from "../../../jobs/types";
import { errorMessage, isDomainError } from "../../../lib/errors";
import { hostCall } from "../hosts/client";
import type { HostTarget } from "../hosts/targets";
import { installPack } from "./pack";
import {
	NOT_A_TEST_SERVER,
	needTestServer,
	type PanelServer,
	testAccount,
} from "./panel";
import { type PluginList, readPlugins } from "./plugin-list";

/** Rows looked at in one run, the longest waiting first. */
const BATCH = 5;
const MAX_ATTEMPTS = 5;
const GIVE_UP_MS = 60 * 60_000;
const WIPE_TIMEOUT_MS = 5 * 60_000;
const MESSAGE_MAX = 400;
const NAMES_SHOWN = 5;
const LATE = "Setup did not finish in an hour. Press Set up again.";

type Notes = Pick<JobContext, "log" | "signal">;

/** What a step leaves in the row; `goOn` starts the next step at once. */
interface Next {
	goOn?: boolean;
	message: string;
	state: TestSetupState;
	version?: string;
}

interface Turn {
	signal: AbortSignal;
	target: HostTarget;
}

/** The game answers with its players: it runs, and is not still downloading. */
async function isPlaying({ signal, target }: Turn): Promise<boolean> {
	const { state, stats } = await hostCall<{
		state?: string | null;
		stats?: { players?: unknown } | null;
	}>(target, "GET", "/stats", { signal });
	return state === "running" && Boolean(stats?.players);
}

function listResult({ broken, running, titan }: PluginList): Next {
	if (broken.length > 0) {
		const names = broken.slice(0, NAMES_SHOWN).join(", ");
		return {
			message: `${broken.length} plugins did not start: ${names}`,
			state: "failed",
		};
	}
	return titan === 0
		? { message: "Waiting for the plugins to start", state: "restarting" }
		: {
				message: `${running} plugins run, ${titan} of them from Titan.`,
				state: "ready",
			};
}

const STEPS: Partial<Record<TestSetupState, (turn: Turn) => Promise<Next>>> = {
	async installing({ signal, target }) {
		const version = await installPack(target, signal);
		return {
			message: "The game starts again with the plugins",
			state: "restarting",
			version,
		};
	},
	async restarting(turn) {
		const waiting: Next = {
			message: "Waiting for the game to start",
			state: "restarting",
		};
		if (!(await isPlaying(turn))) {
			return waiting;
		}
		const list = await readPlugins(turn.target, turn.signal);
		return list ? listResult(list) : waiting;
	},
	async waiting(turn) {
		return (await isPlaying(turn))
			? {
					goOn: true,
					message: "SourceMod and the Titan plugins are being put on it",
					state: "installing",
				}
			: {
					message: "TF2 is being downloaded. This takes 10 to 20 minutes.",
					state: "waiting",
				};
	},
	async wiping({ signal, target }) {
		await hostCall(target, "POST", "/reinstall", {
			json: { wipeData: true },
			signal,
			timeoutMs: WIPE_TIMEOUT_MS,
		});
		return {
			message: "All files are gone. TF2 is being downloaded again.",
			state: "waiting",
		};
	},
};

/** Why nothing can be done on it now; null when it is on. */
function notOn(server: PanelServer): string | null {
	if (server.status === "hibernated") {
		return "It is asleep. Wake it and the setup goes on.";
	}
	if (server.status !== "active" || server.agentConnected === false) {
		return server.statusMessage?.trim() || "The machine is getting ready";
	}
	return null;
}

const isGone = (error: unknown): boolean =>
	isDomainError(error) && error.code === "HOST_NOT_FOUND";

/** Staff asked again or deleted it meanwhile: this run has no say any more. */
class Superseded extends Error {}

async function save(
	row: TestServerRow,
	set: Partial<TestServerRow>
): Promise<TestServerRow> {
	const next = await TestServerModel.findOneAndUpdate(
		{ _id: row._id, requestedAt: row.requestedAt },
		{ $set: { ...set, checkedAt: new Date() } },
		{ returnDocument: "after" }
	).lean<TestServerRow>();
	if (!next) {
		throw new Superseded();
	}
	return next;
}

const keep = (row: TestServerRow, next: Next): Promise<TestServerRow> =>
	save(row, {
		message: next.message.slice(0, MESSAGE_MAX),
		open: next.state !== "ready" && next.state !== "failed",
		state: next.state,
		...(next.version ? { version: next.version } : {}),
	});

/** The steps that can be done now, one after the other. */
async function workOff(
	first: TestServerRow,
	signal: AbortSignal
): Promise<TestServerRow> {
	let row = first;
	// Every step at most once in a run.
	for (const _ of TEST_SETUP_STATES) {
		// biome-ignore lint/performance/noAwaitInLoops: the steps build on each other
		const { server, target } = await needTestServer(row.serverId);
		const problem = notOn(server);
		const step = STEPS[row.state];
		if (problem || !step) {
			return save(row, { message: (problem ?? "").slice(0, MESSAGE_MAX) });
		}
		const next = await step({ signal, target });
		row = await keep(row, next);
		if (!next.goOn) {
			break;
		}
	}
	return row;
}

type RowResult = "deleted" | "gaveUp" | "later" | "ready";

async function afterError(
	row: TestServerRow,
	error: unknown
): Promise<RowResult> {
	if (isGone(error)) {
		await TestServerModel.deleteOne({
			_id: row._id,
			requestedAt: row.requestedAt,
		});
		return "deleted";
	}
	const attempts = row.attempts + 1;
	const refused = isDomainError(error) && error.code === NOT_A_TEST_SERVER.code;
	const gaveUp = refused || attempts >= MAX_ATTEMPTS;
	// No row to change: staff asked again meanwhile, and that setup goes on.
	await TestServerModel.updateOne(
		{ _id: row._id, requestedAt: row.requestedAt },
		{
			$set: {
				attempts,
				checkedAt: new Date(),
				message: errorMessage(error).slice(0, MESSAGE_MAX),
				open: !gaveUp,
				...(gaveUp ? { state: "failed" as const } : {}),
			},
		}
	);
	return gaveUp ? "gaveUp" : "later";
}

async function runRow(
	row: TestServerRow,
	signal: AbortSignal
): Promise<RowResult> {
	try {
		if (Date.now() - row.requestedAt.getTime() > GIVE_UP_MS) {
			await save(row, { message: LATE, open: false, state: "failed" });
			return "gaveUp";
		}
		const { state } = await workOff(row, signal);
		if (state === "failed") {
			return "gaveUp";
		}
		return state === "ready" ? "ready" : "later";
	} catch (error) {
		// A stopped run is not the server's fault: the next one goes on.
		if (error instanceof Superseded || signal.aborted) {
			return "later";
		}
		// The state in the row may be a later one than `row` has.
		const now = await TestServerModel.findOne({
			_id: row._id,
			requestedAt: row.requestedAt,
		}).lean<TestServerRow>();
		return now ? await afterError(now, error) : "later";
	}
}

/** One run of the job; asks only the database when there is nothing to do. */
export async function runTestServerSetups(ctx: Notes) {
	const count: Record<RowResult, number> = {
		deleted: 0,
		gaveUp: 0,
		later: 0,
		ready: 0,
	};
	const rows = await TestServerModel.find({ open: true })
		.sort({ checkedAt: 1 })
		.limit(BATCH)
		.lean<TestServerRow[]>();
	if (rows.length === 0 || testAccount().problem) {
		return count;
	}
	for (const row of rows) {
		if (ctx.signal.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one install at a time is enough for this server
		const result = await runRow(row, ctx.signal);
		count[result] += 1;
		if (result === "gaveUp") {
			ctx.log("test server setup gave up", { server: row.serverId });
		}
	}
	return count;
}
