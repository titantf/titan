// The Hunt (#387), every minute: ends a hunt whose time is up, starts the
// next one, takes cards back from holders who stopped playing (#2027), hides
// the next card, and tells Discord. A missed or repeated run changes nothing
// twice, and one step that fails does not hold up the others.
import { endDueHunt } from "../services/hunt/end";
import { announceHunt, announceWin } from "../services/hunt/notices";
import { tendHunt } from "../services/hunt/place";
import { startNextHunt } from "../services/hunt/start";
import { takeBack } from "../services/hunt/take-back";
import { watchCards } from "../services/hunt/watch";
import { defineJob, type JobContext } from "./types";

/** Warns holders and takes back the cards that are due. */
async function returnCards(ctx: JobContext) {
	const { due, failed, hunt, warned } = await watchCards();
	const errors = [...failed];
	let back = 0;
	for (const one of hunt ? due : []) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: nine cards at most, one transaction each
			if (hunt && (await takeBack(hunt._id, one))) {
				back += 1;
				ctx.log("a card of The Hunt is back in play", {
					card: one.card.card,
					hunt: hunt.number,
					why: one.why,
				});
			}
		} catch (error) {
			errors.push(error);
		}
	}
	if (errors.length > 0) {
		throw errors[0];
	}
	return { back, due: due.length, warned };
}

async function start(ctx: JobContext) {
	const number = await startNextHunt();
	if (number !== null) {
		ctx.log(`started hunt ${number}`, { hunt: number });
	}
	return number;
}

async function end(ctx: JobContext) {
	const ended = await endDueHunt();
	if (ended) {
		ctx.log(`ended hunt ${ended.number}`, ended);
	}
	return ended;
}

async function tend(ctx: JobContext) {
	const stats = await tendHunt();
	if (stats.closed + stats.hidden + stats.returned > 0) {
		ctx.log("moved the cards of The Hunt", { ...stats });
	}
	return stats;
}

/** In the order they run. */
const STEPS: [string, (ctx: JobContext) => Promise<unknown>][] = [
	["ended", end],
	["started", start],
	["returns", returnCards],
	["tended", tend],
	["told", () => announceHunt()],
	["won", () => announceWin()],
];

export const huntJob = defineJob({
	name: "hunt",
	onTheMinute: true,
	async run(ctx) {
		const result: Record<string, unknown> = {};
		const errors: unknown[] = [];
		for (const [name, step] of STEPS) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: each step builds on the one before
				result[name] = await step(ctx);
			} catch (error) {
				errors.push(error);
			}
		}
		if (errors.length > 0) {
			throw errors[0];
		}
		return result;
	},
	runOnStart: true,
	schedule: "* * * * *",
	timeoutMs: 55_000,
});
