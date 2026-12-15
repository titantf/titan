// The old site's unreleased features and items (UnreleasedEntry, imported by
// ./legacy-unreleased.ts) never reach the public: after an import, no public
// read, listing, search, shop or item endpoint answers with any of them, and
// no server code but the importer and its script reads the collection.
// Runs on the test database only; never on prod.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/updates/legacy-unreleased-hidden.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Glob } from "bun";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, UnreleasedEntryModel } = await import("@hype/db");
const { PUBLIC_READS } = await import("@hype/contracts/public-reads");
const { createApp } = await import("../../app");
const { importLegacyUnreleased, LEGACY_UNRELEASED } = await import(
	"./legacy-unreleased"
);

const app = createApp();
const READS_UNRELEASED_RE =
	/UnreleasedEntry|unreleased_entries|legacy_unreleased|legacy-unreleased/;

/** A word no other fixture or page text contains. */
const MARK = "qzxhidden";
const ROWS = [
	{
		alias: `${MARK}-hoverboard`,
		content: `The ${MARK} hoverboard, out in Q4.`,
		end: "TBA",
		legacyId: 1,
		name: `${MARK} Hoverboard`,
		released: 0,
		start: "Q3 2020",
	},
	{
		alias: `${MARK}-cape`,
		content: `A ${MARK} cape for the hub.`,
		end: "",
		legacyId: 2,
		name: `${MARK} Cape`,
		released: 0,
		start: "",
	},
];

/** Public endpoints that list, search or show items, the shop and posts. */
const SEARCHES = [
	`/api/core/search?q=${MARK}`,
	`/api/core/search/users?q=${MARK}`,
	`/api/commerce/shop/items?q=${MARK}`,
	`/api/commerce/shop/items?search=${MARK}`,
	"/api/commerce/shop/items",
	`/api/market/listings?q=${MARK}`,
	`/api/updates?q=${MARK}`,
	"/api/updates",
	"/api/updates/rss",
	"/api/updates/sitemap",
	`/api/maps?q=${MARK}`,
	`/api/items/drops?q=${MARK}`,
	"/api/stats/items",
];

beforeAll(async () => {
	await resetTestDatabase();
	await mongoose.connection
		.collection(LEGACY_UNRELEASED)
		.insertMany(ROWS.map((r) => ({ ...r })));
	const report = await importLegacyUnreleased();
	expect(report.created).toBe(ROWS.length);
	expect(await UnreleasedEntryModel.countDocuments()).toBe(ROWS.length);
}, 60_000);

afterAll(async () => {
	await mongoose.connection.asPromise();
	// Let the models' index builds finish, or they recreate the database.
	await Promise.all(
		Object.values(mongoose.models).map((m) => m.init().catch(() => undefined))
	);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("imported unreleased entries stay hidden", () => {
	const paths = [
		...new Set([
			...PUBLIC_READS.flatMap((r) => (r.sample ? [r.sample] : [])),
			...SEARCHES,
		]),
	];
	for (const path of paths) {
		test(`${path} names none of them`, async () => {
			const res = await app.request(path, {
				headers: { "x-forwarded-for": "203.0.113.9" },
			});
			const body = (await res.text()).toLowerCase();
			expect(body).not.toContain(MARK);
		}, 30_000);
	}

	test("only the importer and its script read the collection", () => {
		const root = join(import.meta.dir, "../..");
		const allowed = new Set([
			"scripts/legacy-imports.ts",
			"services/updates/legacy-unreleased.ts",
		]);
		const readers: string[] = [];
		for (const file of new Glob("**/*.{ts,tsx}").scanSync(root)) {
			if (file.includes(".test.") || file.includes("node_modules")) {
				continue;
			}
			const text = readFileSync(join(root, file), "utf8");
			if (READS_UNRELEASED_RE.test(text)) {
				readers.push(file.replaceAll("\\", "/"));
			}
		}
		expect(readers.filter((f) => !allowed.has(f))).toEqual([]);
	});
});
