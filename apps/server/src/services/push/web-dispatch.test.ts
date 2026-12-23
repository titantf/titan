// Browser notifications (#1532) from the bell to the device: who gets what,
// one event shown once, read in one place, dead and signed-out browsers. Push
// services are faked. The wire format: web-push.test.ts. The launcher:
// launcher-feed.test.ts. The routes: web-subscriptions.test.ts.
import { describe, expect, test } from "bun:test";

import {
	addBrowser,
	bell,
	db,
	dispatch,
	ELSEWHERE,
	fakeServices,
	HOME,
	makePlayer,
	newSession,
	runLauncher,
	setPrefs,
	setupPushDatabase,
	shownIn,
} from "./testing/browsers";

const { dispatchPendingPushes } = await import("./dispatch");
const { buildWebMessages, CLEARS_PER_DAY, clearReadInBrowsers } = await import(
	"./web-dispatch"
);
const { mongoose, SessionModel, WebPushSubscriptionModel } = db;

setupPushDatabase();

describe("messages", () => {
	const row = (type: string, category: string, message = "m") => ({
		_id: new mongoose.Types.ObjectId(),
		category,
		message,
		title: "t",
		type,
	});

	test("one kind is one message: the text of one, the count of several", () => {
		const [offer, sold, soldToo] = [
			row("trade.received", "trading"),
			row("market.sold", "market"),
			row("market.sold", "market"),
		];
		const messages = buildWebMessages([offer, sold, soldToo], {
			showPrivateText: false,
			steamId: null,
		});
		expect(messages.map((m) => m.groupLabel)).toEqual(["Trading", "Market"]);
		expect(messages[0]?.single).toEqual({
			body: "m",
			title: "t",
			url: "/notifications",
		});
		expect(messages[1]?.single).toBeUndefined();
		expect(messages[1]?.ids).toEqual([String(sold._id), String(soldToo._id)]);
	});

	test("quoted text only when the player asked for it", () => {
		const said = row("forum.reply", "forum", 'Ann replied: "see you at 8"');
		const bodyWith = (showPrivateText: boolean) =>
			buildWebMessages([said], { showPrivateText, steamId: null })[0]?.single
				?.body;
		expect(bodyWith(false)).toBe("Ann replied.");
		expect(bodyWith(true)).toBe('Ann replied: "see you at 8"');
	});
});

describe("dispatch to browsers", () => {
	test("every browser of the player gets it once and remembers it", async () => {
		const player = await makePlayer();
		const first = await addBrowser(player);
		const second = await addBrowser(player);
		const id = await bell(player);
		const { calls, stats } = await dispatch();
		expect(calls.sort()).toEqual([first, second].sort());
		expect(stats.webSent).toBe(2);
		expect(await shownIn(first)).toEqual([id]);
		expect((await dispatch()).calls).toHaveLength(0);
	});

	test("a computer stays quiet while the launcher runs next to it", async () => {
		const player = await makePlayer();
		await addBrowser(player);
		const phone = await addBrowser(player, { phone: true });
		const work = await addBrowser(player, { ip: ELSEWHERE });
		await runLauncher(player);
		await bell(player);
		expect((await dispatch()).calls.sort()).toEqual([phone, work].sort());

		// The launcher's switch is off: it shows nothing, so the browser does.
		await setPrefs(player, { launcher: false });
		await bell(player);
		expect((await dispatch()).calls).toHaveLength(3);
	});

	test("a launcher that is gone silences nobody", async () => {
		const player = await makePlayer();
		const endpoint = await addBrowser(player);
		await runLauncher(player, HOME, -1);
		await bell(player);
		expect((await dispatch()).calls).toEqual([endpoint]);
	});

	test("the category switches count here too; the phone app's switch does not", async () => {
		const player = await makePlayer();
		const endpoint = await addBrowser(player);
		await setPrefs(player, { "categories.trading": false, push: false });
		await bell(player);
		await bell(player, { category: "activity", type: "social.like" });
		const none = await dispatch();
		expect(none.calls).toHaveLength(0);
		expect(none.stats.skipped.prefs).toBe(2);
		await bell(player, { category: "market", type: "market.sold" });
		expect((await dispatch()).calls).toEqual([endpoint]);
	});

	test("what was read before it was sent is not sent", async () => {
		const player = await makePlayer();
		await addBrowser(player);
		await bell(player, { read: true });
		expect((await dispatch()).calls).toHaveLength(0);
	});

	test("dead subscriptions and signed-out browsers are removed", async () => {
		const player = await makePlayer();
		const dead = await addBrowser(player);
		const other = await newSession(player.id);
		const signedOut = await addBrowser(player, {
			sessionId: other.sessionId,
		});
		await SessionModel.deleteOne({ _id: other.sessionId });
		await bell(player);
		const { calls, stats } = await dispatch(410);
		expect(calls).toEqual([dead]);
		expect(stats.webGone).toBe(1);
		expect(
			await WebPushSubscriptionModel.countDocuments({
				endpoint: { $in: [dead, signedOut] },
			})
		).toBe(0);
	});

	test("without server keys nothing is sent to browsers", async () => {
		const player = await makePlayer();
		await addBrowser(player);
		await bell(player);
		const services = fakeServices();
		const stats = await dispatchPendingPushes({
			vapid: null,
			webFetch: services.send,
		});
		expect(services.calls).toHaveLength(0);
		expect(stats.skipped.noDevice).toBe(1);
	});
});

describe("read in one place", () => {
	test("the other browsers close it, a few times a day at most", async () => {
		const player = await makePlayer();
		const reading = await addBrowser(player);
		const other = await newSession(player.id);
		const { sessionId } = other;
		const chrome = await addBrowser(player, { sessionId });
		const safari = await addBrowser(player, {
			host: "web.push.apple.com",
			sessionId,
		});
		const services = fakeServices();
		for (let i = 0; i <= CLEARS_PER_DAY; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one read after another
			const id = await bell(player);
			await dispatch();
			expect(await shownIn(chrome)).toEqual([id]);
			await clearReadInBrowsers(
				{ sessionId: player.sessionId, userId: player.id },
				i === 0 ? "all" : [id],
				{ send: services.send }
			);
			const left = await Promise.all([reading, chrome, safari].map(shownIn));
			expect(left).toEqual([[], [], []]);
		}
		expect(services.calls).toEqual(
			Array.from({ length: CLEARS_PER_DAY }, () => chrome)
		);
	});
});
