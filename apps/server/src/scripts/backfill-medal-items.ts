/**
 * Medals as items (#769, #226): give every player a copy of each medal they
 * earned before medal items shipped (services/medals/items.ts), marked new.
 * Before that it marks the medals and board titles players already hold as
 * new, once ever (services/medals/mark-held.ts).
 *   bun apps/server/src/scripts/backfill-medal-items.ts            dry run: counts only
 *   bun apps/server/src/scripts/backfill-medal-items.ts --write    marks and grants
 * Options, to keep the load on a live database small:
 *   --active        only players with a Titan 3 number (first)
 *   --limit <n>     stop after this many profiles
 *   --after <id>    go on after this profile (each page prints its last one)
 *   --parallel <n>  players at once (default 1)
 *   --pause <n>     rest after each group, as a share of the time it took
 *                   (default 1: work half of the time)
 *   --watch <url>   read this page between pages of players; wait while it is
 *                   slow or down, and stop when it stays so
 * Safe to run twice: one grant per player and medal (a unique index), so a
 * second run grants nothing more. Takes nothing away.
 */
import { parseArgs } from "node:util";

import { createDb, mongoose, ProfileModel } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { titan3PlayerIds } from "../services/medals/catch-up";
import { syncMedalItems } from "../services/medals/items";
import { markHeldCopiesNew } from "../services/medals/mark-held";

const { values } = parseArgs({
	options: {
		active: { type: "boolean" },
		after: { type: "string" },
		limit: { type: "string" },
		parallel: { default: "1", type: "string" },
		pause: { default: "1", type: "string" },
		watch: { type: "string" },
		write: { type: "boolean" },
	},
});
const write = values.write === true;
const limit = values.limit ? Number(values.limit) : Number.POSITIVE_INFINITY;
const parallel = Math.max(1, Number(values.parallel) || 1);
const pause = Math.max(0, Number(values.pause) || 0);
/** Profiles read per page. */
const PAGE = 200;
/** A watched page slower than this means the site is busy. */
const SLOW_MS = 1500;
const WAIT_MS = 30_000;
/** Waits in a row before the run gives up (10 minutes). */
const MAX_WAITS = 20;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const totals = {
	created: 0,
	earned: 0,
	failed: 0,
	granted: 0,
	held: 0,
	players: 0,
	skipped: 0,
};

async function one(userId: mongoose.Types.ObjectId): Promise<void> {
	try {
		const r = await syncMedalItems(userId, {
			dryRun: !write,
			source: "backfill",
		});
		if (!r.player) {
			totals.skipped += 1;
			return;
		}
		totals.players += 1;
		totals.created += r.created;
		totals.earned += r.earned;
		totals.granted += write ? r.granted : r.earned - r.held;
		totals.held += r.held;
	} catch (error) {
		totals.failed += 1;
		console.error(`  failed: user ${String(userId)}`, error);
	}
}

/** Whether the watched page answers well and fast. */
async function healthy(url: string): Promise<boolean> {
	const started = Date.now();
	try {
		const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
		await response.arrayBuffer();
		return response.ok && Date.now() - started <= SLOW_MS;
	} catch {
		return false;
	}
}

/** Wait until the site is well; false when it stays slow or down. */
async function siteReady(): Promise<boolean> {
	if (!values.watch) {
		return true;
	}
	for (let waits = 0; waits < MAX_WAITS; waits += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one check at a time
		if (await healthy(values.watch)) {
			return true;
		}
		console.log("  the site is slow, waiting…");
		await sleep(WAIT_MS);
	}
	return false;
}

/** Mark what players already hold, once ever. */
async function markHeld(): Promise<void> {
	const held = await markHeldCopiesNew({ write });
	console.log(
		held.already
			? "  held copies: marked by an earlier run, nothing to do"
			: `  held copies: ${held.medals} medals and ${held.titles} titles of ${held.players} players ${write ? "marked" : "to mark"} new`
	);
}

interface Row {
	_id: mongoose.Types.ObjectId;
	userId: mongoose.Types.ObjectId;
}

const nextPage = (
	who: Record<string, unknown>,
	after: mongoose.Types.ObjectId | null
): Promise<Row[]> =>
	ProfileModel.find(
		{ userId: who, ...(after ? { _id: { $gt: after } } : {}) },
		{ userId: 1 }
	)
		.sort({ _id: 1 })
		.limit(PAGE)
		.lean<Row[]>()
		.exec();

async function syncPage(users: mongoose.Types.ObjectId[]): Promise<void> {
	for (let i = 0; i < users.length; i += parallel) {
		const started = Date.now();
		// biome-ignore lint/performance/noAwaitInLoops: a few players at a time, then a rest, keeps the load on the database small
		await Promise.all(users.slice(i, i + parallel).map(one));
		await sleep((Date.now() - started) * pause);
	}
}

/** Every page of players; false when the site stayed slow. */
async function syncPlayers(): Promise<boolean> {
	const who = values.active ? { $in: await titan3PlayerIds() } : { $ne: null };
	let after = values.after ? new mongoose.Types.ObjectId(values.after) : null;
	let seen = 0;
	while (seen < limit) {
		// biome-ignore lint/performance/noAwaitInLoops: keyset pages, one after the other
		if (!(await siteReady())) {
			console.error(
				`Stopped: the site stays slow. Go on with --after ${String(after)}`
			);
			return false;
		}
		const page = (await nextPage(who, after)).slice(0, limit - seen);
		const last = page.at(-1);
		if (!last) {
			break;
		}
		await syncPage(page.map((row) => row.userId));
		after = last._id;
		seen += page.length;
		console.log(
			`  ${seen} profiles done, ${totals.granted} medals, last ${String(after)}`
		);
	}
	return true;
}

console.log(
	`backfill-medal-items: target ${describeMongoUrl(ENV.DATABASE_URL)}${write ? "" : " (dry run)"}`
);
await createDb(ENV, { appName: "hype-backfill-medal-items", autoIndex: false });

try {
	await markHeld();
	if (!(await syncPlayers())) {
		process.exitCode = 2;
	}
} finally {
	await mongoose.disconnect();
}

console.log(
	`✓ ${totals.players} players, ${totals.earned} medals earned, ${totals.held} already held, ${totals.granted} ${write ? "granted" : "to grant"}, ${totals.created} medal items made, ${totals.skipped} skipped (no player), ${totals.failed} failed`
);
