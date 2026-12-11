// Query plans of the sweep's batches, against the local replica set: each
// rule walks an index oldest first (no collection scan, no in-memory sort)
// and reads about one batch of documents, however many newer rows follow.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	ChatMessageModel,
	DeviceSessionModel,
	NotificationModel,
	ServerConnectModel,
	ServerDisconnectModel,
} from "@hype/db";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { loadHolds } from "./holds";
import { retentionCutoff } from "./periods";
import type { Filter, RetentionRule } from "./rule";
import { ruleCollection } from "./rule";
import {
	chatMessageRule,
	deviceSessionRule,
	notificationRule,
	serverConnectRule,
	serverDisconnectRule,
} from "./rules";
import { batchCursor } from "./sweep";
import {
	closeRetentionDb,
	daysAgo,
	newSteamId,
	openRetentionDb,
	SETUP_TIMEOUT_MS,
} from "./test-helpers";

const ROWS = 300;
const BATCH = 50;

const fields: Record<string, () => Filter> = {
	chat_messages: () => ({ channel: "global", steamId: newSteamId() }),
	device_sessions: () => ({ steamId: newSteamId() }),
	notifications: () => ({ type: "t" }),
	server_connects: () => ({ steamId: newSteamId() }),
	server_disconnects: () => ({ steamId: newSteamId() }),
};

async function seed(
	model: { collection: { insertMany: (docs: Filter[]) => Promise<unknown> } },
	name: string
) {
	const make = fields[name] ?? (() => ({}));
	const docs = Array.from({ length: ROWS }, (_, i) => ({
		createdAt: daysAgo(i % 2 === 0 ? 10 : 500 + i),
		...make(),
	}));
	await model.collection.insertMany(docs);
}

interface Explained {
	executionStats: { totalDocsExamined: number };
	queryPlanner: { winningPlan: unknown };
}

beforeAll(async () => {
	await openRetentionDb(SERVER_TEST_DB_URL);
	await Promise.all([
		seed(ChatMessageModel, "chat_messages"),
		seed(DeviceSessionModel, "device_sessions"),
		seed(NotificationModel, "notifications"),
		seed(ServerConnectModel, "server_connects"),
		seed(ServerDisconnectModel, "server_disconnects"),
	]);
}, SETUP_TIMEOUT_MS);
afterAll(closeRetentionDb);

describe("batches read from an index", () => {
	const rules: RetentionRule[] = [
		chatMessageRule,
		deviceSessionRule,
		notificationRule,
		serverConnectRule,
		serverDisconnectRule,
	];
	for (const rule of rules) {
		test(ruleCollection(rule), async () => {
			const now = new Date();
			const cutoff = retentionCutoff(ruleCollection(rule), rule.days);
			const ctx = { cutoff, holds: await loadHolds(now), now };
			const filter = { $and: [rule.expired(cutoff), await rule.notHeld(ctx)] };
			const explained = (await batchCursor(
				rule,
				filter,
				undefined,
				BATCH
			).explain("executionStats")) as unknown as Explained;
			const plan = JSON.stringify(explained.queryPlanner.winningPlan);
			expect(plan).toContain("IXSCAN");
			expect(plan).not.toContain("COLLSCAN");
			expect(plan).not.toContain('"stage":"SORT"');
			expect(explained.executionStats.totalDocsExamined).toBeLessThanOrEqual(
				BATCH
			);
		});
	}
});
