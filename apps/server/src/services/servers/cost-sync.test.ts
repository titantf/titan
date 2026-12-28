// A deploy uses the day's Azure prices again (titantf/titan#3820).
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;

const { mongoose, ServerCostMonthModel } = await import("@hype/db");
const { REUSE_PRICES_MS, specOf, syncServerCosts } = await import(
	"./cost-sync"
);

type Machine = Parameters<typeof specOf>[0];

const MACHINES: Machine[] = [
	{
		disk: { gb: 64, sku: "StandardSSD_LRS" },
		name: "one",
		publicIps: [],
		region: "eastasia",
		size: "Standard_D4as_v5",
	},
];
const READ_AT = new Date("2026-12-10T03:23:00Z");
const after = (ms: number) => new Date(READ_AT.getTime() + ms);
const HOUR = 3_600_000;

let asked = 0;
const price = (machines: readonly Machine[]) => {
	asked += 1;
	return Promise.resolve(
		machines.map((m) => ({
			cost: 100,
			location: m.region,
			name: m.name,
			publicIps: [...m.publicIps],
			serverIds: [],
			spec: specOf(m),
		}))
	);
};
const start = (now: Date, machines = MACHINES) =>
	syncServerCosts({ machines, now, price, reuse: true });
const december = () =>
	ServerCostMonthModel.findOne({ month: "2026-12" }).lean();

beforeEach(async () => {
	await mongoose.connection.asPromise();
	await resetTestDatabase();
	await syncServerCosts({ machines: MACHINES, now: READ_AT, price });
	asked = 0;
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("a deploy", () => {
	test("uses fresh prices again and still counts the month so far", async () => {
		const before = await december();
		await start(after(10 * HOUR));
		const row = await december();
		expect(asked).toBe(0);
		expect(row?.fetchedAt).toEqual(READ_AT);
		expect(row?.forecastCents).toBe(10_000);
		expect(row?.actualCents ?? 0).toBeGreaterThan(before?.actualCents ?? 0);
	});

	test("asks Azure for old prices, a new month and a changed machine", async () => {
		await start(after(REUSE_PRICES_MS));
		expect(asked).toBe(1);
		await start(new Date("2027-01-01T00:05:00Z"));
		expect(asked).toBe(2);
		const [one] = MACHINES as [Machine];
		await start(after(REUSE_PRICES_MS + HOUR), [
			{ ...one, size: "Standard_D8as_v5" },
		]);
		expect(asked).toBe(3);
	});
});

test("the daily run always asks Azure", async () => {
	const now = after(HOUR);
	await syncServerCosts({ machines: MACHINES, now, price });
	expect(asked).toBe(1);
	expect((await december())?.fetchedAt).toEqual(now);
});
