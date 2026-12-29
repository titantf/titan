// Query-plan guards for a player's notifications: the site's list, the in-game
// !inbox and the counts of the summary read their page or index entries, not
// every notification the player ever got.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mongoose, NotificationModel, ProfileModel } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { testDatabaseUrl } from "../../testing/db";
import {
	expectIndexed,
	profiledReads,
	readsOn,
} from "../../testing/plan-checks";

// The server modules connect to DATABASE_URL on import. A profiled suite has
// a database of its own (testing/db.ts).
process.env.DATABASE_URL = testDatabaseUrl("notification_plans");
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { notificationsRoutes } = await import("./notifications");
const { listInbox } = await import("../../services/game/players-chat/inbox");

/** Notifications of the player: a scan or a sort is far above any bound. */
const ROWS = 2000;
const LIMIT = 20;
/** `LIMIT + 1` for each branch of the cursor's $or. */
const PAGE_DOCS = 2 * (LIMIT + 1);
const STEAM_ID = "76561198000000431";
const player = new mongoose.Types.ObjectId();
const start = Date.now() - 30 * 86_400_000;

/**
 * MongoDB may leave a read out of its profile: a miss is measured again, a real
 * scan, sort or extra row fails every time.
 */
const MEASURE_AGAIN = { retry: 2 };

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	c.set("user", {
		id: String(player),
		role: "user",
		steamId: STEAM_ID,
	} as unknown as NonNullable<AppEnv["Variables"]["user"]>);
	await next();
});
app.route("/", notificationsRoutes);
app.onError(onError);

async function get<T>(path: string): Promise<T> {
	const res = await app.request(path);
	expect(res.status).toBe(200);
	return (await res.json()) as T;
}

interface Page {
	items: { id: string }[];
	nextCursor: string | null;
}

beforeAll(async () => {
	await mongoose.connection.asPromise();
	await Promise.all(
		[NotificationModel, ProfileModel].map((model) =>
			model.createCollection().then(() => model.syncIndexes())
		)
	);
	await ProfileModel.collection.insertOne({
		name: "Alpha",
		steamId: STEAM_ID,
		userId: player,
	});
	// Half of them trading, half of each category unread.
	await NotificationModel.collection.insertMany(
		Array.from({ length: ROWS }, (_, i) => ({
			category: i % 2 === 0 ? "trading" : "system",
			createdAt: new Date(start + i * 1000),
			message: `message ${i}`,
			read: i % 4 < 2,
			recipientId: player,
			title: "Notification",
			type: "test.notice",
			viewed: true,
		}))
	);
}, 120_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

test.each([
	["everything", ""],
	["oldest first", "&sort=oldest"],
	["one category", "&category=trading"],
	["unread", "&unread=1"],
])(
	"a page of the list reads its own rows: %s",
	async (_name, view) => {
		const ops = await profiledReads(async () => {
			const first = await get<Page>(`/?limit=${LIMIT}${view}`);
			expect(first.items).toHaveLength(LIMIT);
			const cursor = encodeURIComponent(first.nextCursor ?? "");
			const next = await get<Page>(`/?limit=${LIMIT}${view}&cursor=${cursor}`);
			const seen = [...first.items, ...next.items].map((item) => item.id);
			expect(new Set(seen).size).toBe(2 * LIMIT);
		});
		expectIndexed(ops, "notifications", PAGE_DOCS, 2);
	},
	MEASURE_AGAIN
);

test(
	"the in-game inbox reads its own rows",
	async () => {
		const ops = await profiledReads(async () => {
			const inbox = await listInbox(STEAM_ID, { limit: 5 });
			expect(inbox.items).toHaveLength(5);
			expect(inbox.unread).toBe(ROWS / 2);
		});
		expectIndexed(ops, "notifications", 6, 2);
	},
	MEASURE_AGAIN
);

test(
	"the summary counts from the indexes alone",
	async () => {
		const ops = await profiledReads(async () => {
			const summary = await get<{
				byCategory: Record<string, { total: number; unread: number }>;
				total: number;
				unread: number;
			}>("/summary");
			expect(summary).toMatchObject({
				byCategory: {
					system: { total: ROWS / 2, unread: ROWS / 4 },
					trading: { total: ROWS / 2, unread: ROWS / 4 },
				},
				total: ROWS,
				unread: ROWS / 2,
			});
		});
		// Three counts, the categories and the years.
		const reads = readsOn(ops, "notifications");
		expect(reads.length).toBeGreaterThanOrEqual(5);
		for (const op of reads) {
			expect(op.planSummary ?? "").not.toContain("COLLSCAN");
			expect(op.docsExamined ?? 0).toBe(0);
		}
	},
	MEASURE_AGAIN
);
