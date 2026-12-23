// The routes a browser calls for its notifications (#1532): turning them on
// and off, and asking what was read.
import { describe, expect, test } from "bun:test";
import { MAX_WEB_PUSH_PER_USER } from "@hype/contracts/push";

import {
	addBrowser,
	bell,
	call,
	db,
	errorCode,
	HOME,
	makePlayer,
	networkKey,
	newBrowser,
	type Player,
	serverKeys,
	setupPushDatabase,
} from "./testing/browsers";

const { mongoose, SessionModel, WebPushSubscriptionModel } = db;

setupPushDatabase();

describe("GET /api/core/notifications/read-state", () => {
	test("read, deleted and foreign ids count as read", async () => {
		const [player, stranger] = [await makePlayer(), await makePlayer()];
		const unread = await bell(player);
		const read = await bell(player, { read: true });
		const foreign = await bell(stranger);
		const gone = String(new mongoose.Types.ObjectId());
		const res = await call(
			"GET",
			`/api/core/notifications/read-state?ids=${[unread, read, foreign, gone].join(",")}`,
			player
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ read: [read, foreign, gone] });
		const bad = await call(
			"GET",
			"/api/core/notifications/read-state?ids=x",
			player
		);
		expect(bad.status).toBe(400);
	});
});

describe("/api/core/web-push", () => {
	test("needs a signed-in player", async () => {
		expect((await call("GET", "/api/core/web-push", null)).status).toBe(401);
		expect(
			(await call("POST", "/api/core/web-push", null, newBrowser())).status
		).toBe(401);
	});

	test("the key, turning on (twice is once) and off", async () => {
		const player = await makePlayer();
		const key = await call("GET", "/api/core/web-push", player);
		expect(await key.json()).toEqual({ publicKey: serverKeys.shared });
		const browser = newBrowser();
		for (let i = 0; i < 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: a repeated request
			const res = await call("POST", "/api/core/web-push", player, browser);
			expect(res.status).toBe(200);
		}
		const rows = await WebPushSubscriptionModel.find({
			userId: player.id,
		}).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.network).toBe(networkKey(HOME));
		expect(String(rows[0]?.sessionId)).toBe(player.sessionId);

		const { endpoint } = browser;
		const remove = async (who: Player) => {
			const res = await call("POST", "/api/core/web-push/remove", who, {
				endpoint,
			});
			return ((await res.json()) as { removed: boolean }).removed;
		};
		expect(await remove(await makePlayer())).toBe(false);
		expect(await remove(player)).toBe(true);
		expect(await remove(player)).toBe(false);
	});

	test("refuses addresses that are not push services", async () => {
		const res = await call("POST", "/api/core/web-push", await makePlayer(), {
			...newBrowser(),
			endpoint: "https://example.com/hook",
		});
		expect(res.status).toBe(400);
	});

	test("a browser follows the next account only after the first signed out", async () => {
		const [first, second] = [await makePlayer(), await makePlayer()];
		const browser = newBrowser();
		await call("POST", "/api/core/web-push", first, browser);
		await WebPushSubscriptionModel.updateOne(
			{ endpoint: browser.endpoint },
			{ $set: { shown: [new mongoose.Types.ObjectId()] } }
		);
		const early = await call("POST", "/api/core/web-push", second, browser);
		expect(early.status).toBe(409);
		expect(await errorCode(early)).toBe("PUSH_TOKEN_IN_USE");
		await SessionModel.deleteOne({ _id: first.sessionId });
		const moved = await call("POST", "/api/core/web-push", second, browser);
		expect(moved.status).toBe(200);
		const row = await WebPushSubscriptionModel.findOne({
			endpoint: browser.endpoint,
		}).lean();
		expect(String(row?.userId)).toBe(second.id);
		expect(row?.shown).toEqual([]);
	});

	test("keeps the most recently used browsers", async () => {
		const player = await makePlayer();
		const oldest = await addBrowser(player);
		await WebPushSubscriptionModel.updateOne(
			{ endpoint: oldest },
			{ $set: { lastUsedAt: new Date(0) } }
		);
		for (let i = 0; i < MAX_WEB_PUSH_PER_USER; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one after another
			await addBrowser(player);
		}
		const left = await WebPushSubscriptionModel.find({
			userId: player.id,
		}).lean();
		expect(left).toHaveLength(MAX_WEB_PUSH_PER_USER);
		expect(left.some((row) => row.endpoint === oldest)).toBe(false);
	});
});
