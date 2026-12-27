import { describe, expect, test } from "bun:test";

import { placesFull, placesTaken } from "./contract-places";
import { take } from "./sample-actions";
import { sampleHub } from "./sample-hub";
import {
	entryFeeLine,
	takenAtOnce,
	takesFromBoard,
	takeWords,
} from "./take-words";
import type { HubContract } from "./types";

const NOW = Date.UTC(2026, 10, 30);

function sample(id: string): HubContract {
	const found = sampleHub(NOW, "busy").contracts.find((c) => c.id === id);
	if (!found) {
		throw new Error(`no sample contract ${id}`);
	}
	return found;
}

describe("taking a contract", () => {
	test("jobs, side and class contracts are taken, packs and quests are not", () => {
		const job = sample("job-night");
		expect(takesFromBoard(job)).toBe(true);
		expect(takesFromBoard({ ...job, kind: "side" })).toBe(true);
		expect(takesFromBoard({ ...job, kind: "class" })).toBe(true);
		expect(takesFromBoard({ ...job, kind: "challenge" })).toBe(false);
		expect(takesFromBoard({ ...job, kind: "quest" })).toBe(false);
	});

	test("the confirm names the limit and what dropping costs", () => {
		const job = {
			...sample("job-night"),
			dropFees: { overdueCents: 19_500, startCents: 11_232 },
			lateFeeCents: 1950,
			timeLimitSeconds: 86_400,
		};
		const words = takeWords(job);
		expect(words.button).toBe("Take contract");
		expect(words.title).toBe(`Take ${job.name}?`);
		expect(words.description).toContain("The time limit of 1 d starts now.");
		// Late but finished within the grace time costs nothing.
		expect(words.description).toContain(
			"If it is still not finished 2 d after the time limit, it ends and a late fee of $19.50 credits is charged."
		);
		expect(words.description).not.toContain("pays nothing");
		expect(takeWords({ ...job, lateUnpaid: true }).description).toContain(
			"a Workshop contract finished late pays nothing."
		);
		expect(words.description).toContain(
			"Dropping it costs $112.32 credits at the start, less as the timer runs down, and $195.00 credits once the time is up."
		);
		const side = takeWords({ ...job, kind: "side", lateFeeCents: 0 });
		expect(side.button).toBe("Take side contract");
		expect(side.description).toContain("Dropping it is free.");
		expect(side.signIn).toBe("Sign in to take this side contract");
		expect(takeWords({ ...job, kind: "class" }).button).toBe(
			"Take class contract"
		);
		for (const text of Object.values(words)) {
			expect(text).not.toContain("—");
		}
	});

	test("a contract that is free both ways skips the confirm", () => {
		const free: HubContract = {
			...sample("job-night"),
			dropFees: undefined,
			entryFee: undefined,
			lateFeeCents: 0,
		};
		expect(takenAtOnce(free)).toBe(true);
		expect(takenAtOnce({ ...free, lateFeeCents: 1950 })).toBe(false);
		expect(
			takenAtOnce({ ...free, entryFee: { amount: 50, currency: "gems" } })
		).toBe(false);
		expect(
			takenAtOnce({ ...free, dropFees: { overdueCents: 2, startCents: 1 } })
		).toBe(false);
		// Dropping a side contract still costs one of the day's.
		expect(takenAtOnce({ ...free, kind: "side" })).toBe(false);
	});

	test("an entry fee is named in full before it is paid (#214)", () => {
		const job: HubContract = { ...sample("job-night"), status: "offered" };
		expect(takeWords(job).confirm).toBe("Take contract");
		expect(entryFeeLine(job)).toBeNull();
		const paid: HubContract = {
			...job,
			entryFee: { amount: 1_250_000, currency: "credits" },
		};
		const words = takeWords(paid);
		expect(words.button).toBe("Take contract");
		expect(words.confirm).toBe("Pay $12,500.00 credits and take it");
		expect(words.description).toStartWith(
			"The entry fee of $12,500.00 credits is taken now. You do not get it back if you drop the contract."
		);
		expect(entryFeeLine(paid)).toBe("Entry fee: $12,500.00 credits");
		expect(entryFeeLine({ ...paid, status: "active" })).toBe(
			"Entry fee paid: $12,500.00 credits"
		);
		const side = takeWords({
			...job,
			entryFee: { amount: 50, currency: "gems" },
			kind: "side",
			lateFeeCents: 0,
		});
		expect(side.confirm).toBe("Pay 50 gems and take it");
		expect(side.description).not.toContain("Dropping it is free.");
	});

	test("the preview takes offered cards while a place is free", () => {
		const hub = sampleHub(NOW, "empty");
		const offered = hub.contracts.find(
			(c) => takesFromBoard(c) && c.status === "offered"
		);
		if (!offered) {
			throw new Error("no offered sample contract");
		}
		const result = take(hub, offered.id, NOW);
		expect(result.error).toBeNull();
		const run = result.hub.contracts.find((c) => c.id === offered.id);
		expect(run?.status).toBe("active");
		expect(placesTaken(result.hub.contracts)).toBe(1);
		const one = { ...result.hub, places: { max: 1, plusMax: 1 } };
		expect(take(one, offered.id, NOW).error).toBe(placesFull(one));
		expect(placesFull(one)).toContain(offered.name);
	});
});
