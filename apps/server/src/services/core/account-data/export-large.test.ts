// The data export of an account with years of history (#4579): the download
// ends well, no collection is missing from it, and the database reads only the
// rows that go into the file. All rows here are made up.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import type { AccountExport } from "@hype/contracts/account-data";

import { clearTestDatabase, resetTestDatabase } from "../../../testing/db";
import { namespaceOf, profileReads } from "../../../testing/profiler";
import { sessionUserFactory } from "../../../testing/session-users";
import { loadTestApp } from "../../../testing/test-app";

const { app, authEnv } = await loadTestApp();
const { mongoose } = await import("@hype/db");
const { buildAccountExport, ROW_LIMIT } = await import("./export");

setDefaultTimeout(180_000);

/** More than the largest backpack on titan.tf held in December 2026. */
const HISTORY = 30_000;
/** Rows of somebody else in each collection. */
const OTHERS = 2000;
const BATCH = 5000;
/** The first batch of a read can be counted again with the rest of it. */
const FIRST_BATCH = 101;
/** MongoDB may leave a read out of its profile: a miss is measured again. */
const MEASURE_AGAIN = { retry: 2 };

type Fields = Record<string, unknown>;
interface Player {
	steamId: string;
	userId: InstanceType<typeof mongoose.Types.ObjectId>;
}

const newId = () => new mongoose.Types.ObjectId();
/** What each collection needs besides the player to keep its unique indexes. */
const LARGE: Record<string, (player: Player, n: number) => Fields> = {
	chat_messages: (_, n) => ({ channel: "global", message: `line ${n}` }),
	found_entries: () => ({
		method: "drop",
		ref: { id: newId(), kind: "item" },
	}),
	item_drops: () => ({ how: "drop", itemId: newId(), notable: false }),
	item_history: ({ userId }, n) => ({
		at: new Date(),
		event: "traded",
		fromUserId: userId,
		seq: n,
		serial: String(userId),
		userIds: [userId],
	}),
	server_connects: () => ({ map: "mvm_decoy", server: "Titan" }),
	server_disconnects: () => ({ map: "mvm_decoy", reason: "left" }),
	store_inventory: () => ({ favourite: false, itemId: newId(), quantity: 1 }),
	user_challenges: () => ({ challengeId: newId(), setId: newId(), status: 1 }),
};
const NAMES = Object.keys(LARGE);

async function fill(player: Player, count: number) {
	for (const [name, fields] of Object.entries(LARGE)) {
		for (let from = 0; from < count; from += BATCH) {
			const rows = Array.from(
				{ length: Math.min(BATCH, count - from) },
				(_, i) => ({
					_id: newId(),
					createdAt: new Date(),
					steamId: player.steamId,
					userId: player.userId,
					...fields(player, from + i),
				})
			);
			// biome-ignore lint/performance/noAwaitInLoops: one batch at a time
			await mongoose.connection.collection(name).insertMany(rows);
		}
	}
}

const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_622_000_000n,
});
let user: Awaited<ReturnType<typeof makeUser>>;

beforeAll(async () => {
	await resetTestDatabase();
	user = await makeUser("user");
	await fill({ steamId: "76561198622999999", userId: newId() }, OTHERS);
	await fill(
		{ steamId: user.steamId, userId: new mongoose.Types.ObjectId(user.id) },
		HISTORY
	);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("the download of a very large account has every collection", async () => {
	const headers = { cookie: user.cookie, origin: authEnv.origin };
	const asked = await app.request("/api/core/account/export", {
		headers,
		method: "POST",
	});
	const { url } = (await asked.json()) as { url: string };
	const started = performance.now();
	const res = await app.request(url, { headers });
	expect(res.status).toBe(200);
	const text = await res.text();
	const seconds = (performance.now() - started) / 1000;
	console.info(
		`export of ${HISTORY} rows in each of ${NAMES.length} collections: ${seconds.toFixed(1)} s, ${(text.length / 1e6).toFixed(1)} MB`
	);
	const file = JSON.parse(text) as AccountExport;
	expect(file.failed).toEqual([]);
	for (const name of NAMES) {
		const part = file.collections[name];
		expect([name, part?.count, part?.truncated]).toEqual([
			name,
			ROW_LIMIT,
			true,
		]);
		const ids = (part?.rows ?? []).map((row) => String(row._id));
		expect(ids).toEqual([...ids].sort());
	}
});

test(
	"the database reads only the rows that go into the file",
	async () => {
		const { ops } = await profileReads(
			() =>
				buildAccountExport({
					createdAt: null,
					name: "large",
					role: "user",
					steamId: user.steamId,
					userId: user.id,
				}),
			{ ns: { $in: NAMES.map(namespaceOf) } },
			(kept) =>
				NAMES.every((name) => kept.some((op) => op.ns === namespaceOf(name)))
		);
		const read = NAMES.map((name) => {
			const own = ops.filter((op) => op.ns === namespaceOf(name));
			const docs = own.reduce((sum, op) => sum + (op.docsExamined ?? 0), 0);
			return { docs, name, reads: own.length };
		});
		console.info(read.map(({ docs, name }) => `${name} ${docs}`).join(", "));
		expect(read.filter(({ reads }) => reads === 0)).toEqual([]);
		expect(
			read.filter(({ docs }) => docs > ROW_LIMIT + 1 + FIRST_BATCH)
		).toEqual([]);
	},
	MEASURE_AGAIN
);
