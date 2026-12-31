// Quote of the day (#195): one quote per UTC day for everyone, no repeat
// before the list is used up, staff changes count from the next day, and only
// removing today's quote picks another. The first quotes are added once.
//
// Run: bun test src/services/daily-quotes/daily-quotes.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	dailyQuoteChangeSchema,
	dailyQuoteInputSchema,
} from "@hype/contracts/daily-quotes";
import {
	DailyQuoteModel,
	DailyQuotePickModel,
	mongoose,
	ServerLogModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import {
	createDailyQuote,
	listDailyQuotes,
	quoteOfTheDay,
	removeDailyQuote,
	updateDailyQuote,
} from "./daily-quotes";
import { DAILY_QUOTES_SEED, seedDailyQuotesOnce } from "./seed";

setDefaultTimeout(30_000);

const actor = { id: new mongoose.Types.ObjectId(), name: "Staff" };
const NOW = new Date("2026-12-24T08:00:00Z");
const DAY_MS = 86_400_000;
const daysOn = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

const add = (text: string, enabled = true) =>
	createDailyQuote(actor, { enabled, speaker: "Heavy", text }, NOW);

const textOn = async (days: number) =>
	(await quoteOfTheDay(daysOn(days)))?.text ?? null;

/** Today's quote as the staff list has it. */
async function todays() {
	await quoteOfTheDay(NOW);
	const quote = (await listDailyQuotes(NOW)).find((q) => q.today);
	if (!quote) {
		throw new Error("no quote today");
	}
	return quote;
}

beforeAll(async () => {
	await setupGameTests(["DailyQuote", "DailyQuotePick", "ServerLog"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	// Not a model's collection, so nothing else is sure to empty it.
	await mongoose.connection.collection("data_migrations").deleteMany({});
});

describe("the pick of the day", () => {
	test("is one quote for every reader of the day", async () => {
		await Promise.all(["one", "two", "three", "four"].map((t) => add(t)));
		const reads = await Promise.all(
			Array.from({ length: 8 }, () => quoteOfTheDay(NOW))
		);
		expect(new Set(reads.map((q) => q?.text)).size).toBe(1);
		expect(await quoteOfTheDay(new Date("2026-12-24T23:59:59Z"))).toEqual(
			reads[0] ?? null
		);
		expect(await DailyQuotePickModel.countDocuments({})).toBe(1);
	});

	test("does not repeat before the list is used up", async () => {
		await Promise.all(["one", "two", "three"].map((t) => add(t)));
		const shown: (string | null)[] = [];
		for (let day = 0; day < 6; day += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each day depends on the days before it
			shown.push(await textOn(day));
		}
		expect(new Set(shown.slice(0, 3)).size).toBe(3);
		expect(shown.slice(3)).toEqual(shown.slice(0, 3));
	});

	test("is nothing while no quote is enabled", async () => {
		expect(await quoteOfTheDay(NOW)).toBeNull();
		await add("off", false);
		expect(await quoteOfTheDay(NOW)).toBeNull();
		await add("on");
		expect(await textOn(0)).toBe("on");
	});
});

describe("staff changes", () => {
	test("editing or switching off today's quote waits for the next day", async () => {
		await Promise.all([add("one"), add("two")]);
		const { id, speaker, text } = await todays();
		await updateDailyQuote(
			actor,
			id,
			{ enabled: false, speaker, text: "new words" },
			NOW
		);
		expect(await textOn(0)).toBe(text);
		const other = text === "one" ? "two" : "one";
		expect(await textOn(1)).toBe(other);
		expect(await textOn(2)).toBe(other);
	});

	test("the switch keeps words that changed since the list was read", async () => {
		const { id } = await add("one");
		await updateDailyQuote(actor, id, { text: "two" }, NOW);
		const off = await updateDailyQuote(actor, id, { enabled: false }, NOW);
		expect(off).toMatchObject({
			enabled: false,
			speaker: "Heavy",
			text: "two",
		});
		expect(await listDailyQuotes(NOW)).toEqual([off]);
		expect(dailyQuoteChangeSchema.safeParse({}).success).toBe(false);
	});

	test("a form opened before someone else's change does not undo it", async () => {
		const { id, version } = await add("one");
		const seen = new Date(String(version));
		await updateDailyQuote(actor, id, { text: "two", version: seen }, NOW);
		await expect(
			updateDailyQuote(actor, id, { text: "three", version: seen }, NOW)
		).rejects.toMatchObject({ status: 409 });
		expect((await listDailyQuotes(NOW))[0]?.text).toBe("two");
	});

	test("removing today's quote picks another, removing any other does not", async () => {
		await Promise.all(["one", "two", "three"].map((t) => add(t)));
		const first = await todays();
		const spare = (await listDailyQuotes(NOW)).find((q) => !q.today);
		await removeDailyQuote(actor, spare?.id ?? "", NOW);
		expect(await textOn(0)).toBe(first.text);

		await removeDailyQuote(actor, first.id, NOW);
		const second = await todays();
		expect(second.id).not.toBe(first.id);
		await removeDailyQuote(actor, second.id, NOW);
		expect(await quoteOfTheDay(NOW)).toBeNull();
	});

	test("refuses a quote twice and an unknown one, and logs each change", async () => {
		const { id } = await add("one");
		await expect(add("one")).rejects.toMatchObject({ status: 409 });
		const missing = String(new mongoose.Types.ObjectId());
		await expect(removeDailyQuote(actor, missing, NOW)).rejects.toMatchObject({
			status: 404,
		});
		await updateDailyQuote(
			actor,
			id,
			{ enabled: true, speaker: "Scout", text: "two" },
			NOW
		);
		await removeDailyQuote(actor, id, NOW);
		expect(await ServerLogModel.countDocuments({})).toBe(3);
	});
});

describe("the first quotes", () => {
	test("are 20 to 40 different ones that staff could have typed", () => {
		expect(DAILY_QUOTES_SEED.length).toBeGreaterThanOrEqual(20);
		expect(DAILY_QUOTES_SEED.length).toBeLessThanOrEqual(40);
		expect(new Set(DAILY_QUOTES_SEED.map((q) => q.text)).size).toBe(
			DAILY_QUOTES_SEED.length
		);
		for (const quote of DAILY_QUOTES_SEED) {
			expect(dailyQuoteInputSchema.parse({ ...quote, enabled: true })).toEqual({
				...quote,
				enabled: true,
			});
		}
	});

	test("are added once, so a removed one stays removed", async () => {
		const total = DAILY_QUOTES_SEED.length;
		expect(await seedDailyQuotesOnce()).toEqual({ changed: total });
		const [quote] = await listDailyQuotes(NOW);
		await removeDailyQuote(actor, quote?.id ?? "", NOW);
		expect(await seedDailyQuotesOnce()).toBeNull();
		expect(await DailyQuoteModel.countDocuments({})).toBe(total - 1);
	});
});
