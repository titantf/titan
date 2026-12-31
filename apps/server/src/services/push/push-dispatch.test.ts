// The notification → push dispatcher: who gets a push, and its text.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	addDevice,
	makeUser,
	mockExpo,
	newToken,
	registerPushSuite,
} from "./push.fixtures";

const {
	mongoose,
	NotificationModel,
	ProfileModel,
	PushTokenModel,
	RateLimitModel,
	SessionModel,
	UserModel,
} = await import("@hype/db");
const { notify } = await import("../core/notifications");
const { pushTextFor } = await import("./content");
const { dispatchPendingPushes, SUMMARY_THRESHOLD, USER_PUSH_LIMIT } =
	await import("./dispatch");

registerPushSuite();

/* -------------------------------- dispatcher ------------------------------ */

describe("notification → push dispatcher", () => {
	beforeEach(async () => {
		// Leftovers from other suites' notifications must not leak into counts.
		await NotificationModel.updateMany({ push: true }, { $unset: { push: 1 } });
	});

	test("every notification path is a push candidate, sent once with a deep link", async () => {
		const user = await makeUser();
		const token = await addDevice(user);
		await notify({
			category: "support",
			href: "/tickets/42",
			message: "Ticket #42 has a new support reply.",
			recipientId: user.id,
			title: "Support Reply",
			type: "support.ticket.reply",
		});
		// Direct model writes (other packages) are covered too.
		await NotificationModel.create({
			category: "trading",
			message: "You received a trade offer.",
			payload: { tradeId: "x" },
			recipientId: user.id,
			title: "Trade Offer #7",
			type: "trade.received",
		});
		const expo = mockExpo();
		const stats = await dispatchPendingPushes({}, expo.client);
		expect(stats.claimed).toBe(2);
		expect(expo.messages).toHaveLength(2);
		expect(expo.messages.map((m) => m.to)).toEqual([token, token]);
		const urls = expo.messages.map((m) => (m.data as { url: string }).url);
		expect(urls).toEqual(["/tickets/42", "/trading"]);
		expect(Object.keys(expo.messages[0]?.data ?? {}).sort()).toEqual([
			"category",
			"notificationId",
			"type",
			"url",
		]);
		const again = mockExpo();
		await dispatchPendingPushes({}, again.client);
		expect(again.messages).toHaveLength(0);
		expect(await NotificationModel.countDocuments({ push: true })).toBe(0);
	});

	test("respects categories, the master switch, quiet hours and opt-outs", async () => {
		const [noForum, off, quiet, inApp] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		await Promise.all([noForum, off, quiet, inApp].map((u) => addDevice(u)));
		await ProfileModel.updateOne(
			{ userId: noForum.id },
			{ $set: { "notificationPrefs.categories.forum": false } }
		);
		await ProfileModel.updateOne(
			{ userId: off.id },
			{ $set: { "notificationPrefs.push": false } }
		);
		// A window around the current UTC minute (wrapping past midnight when
		// needed), so the test passes at any time of day, 23:59 included.
		const nowMinute =
			new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
		await ProfileModel.updateOne(
			{ userId: quiet.id },
			{
				$set: {
					"notificationPrefs.quietHours": {
						enabled: true,
						end: (nowMinute + 60) % 1440,
						start: (nowMinute + 1440 - 5) % 1440,
						timezone: "UTC",
					},
				},
			}
		);
		const base = { message: "m", title: "t", type: "x" };
		await notify({ ...base, category: "forum", recipientId: noForum.id });
		await notify({ ...base, category: "market", recipientId: noForum.id });
		await notify({ ...base, category: "market", recipientId: off.id });
		await notify({ ...base, category: "market", recipientId: quiet.id });
		await notify({
			...base,
			category: "market",
			push: false,
			recipientId: inApp.id,
		});
		const expo = mockExpo();
		const stats = await dispatchPendingPushes({}, expo.client);
		expect(expo.messages).toHaveLength(1);
		expect(
			(expo.messages[0]?.data as { category?: string } | undefined)?.category
		).toBe("market");
		expect(stats.skipped.prefs).toBe(2);
		expect(stats.skipped.quietHours).toBe(1);
	});

	test("a phone the player removed from another device gets no push", async () => {
		const user = await makeUser();
		const [kept, removed] = [await addDevice(user), await addDevice(user)];
		await PushTokenModel.updateOne(
			{ token: removed },
			{ $set: { removedAt: new Date() } }
		);
		await notify({
			category: "market",
			message: "m",
			recipientId: user.id,
			title: "t",
			type: "x",
		});
		const expo = mockExpo();
		await dispatchPendingPushes({}, expo.client);
		expect(expo.messages.map((m) => m.to)).toEqual([kept]);
	});

	test("users without devices, stale and legacy rows are never pushed", async () => {
		const [noDevice, user] = [await makeUser(), await makeUser()];
		await addDevice(user);
		await notify({
			message: "m",
			recipientId: noDevice.id,
			title: "t",
			type: "x",
		});
		await NotificationModel.create({
			createdAt: new Date(Date.now() - 60 * 60_000),
			message: "old",
			recipientId: user.id,
			title: "old",
			type: "x",
		});
		await NotificationModel.collection.insertOne({
			category: "system",
			createdAt: new Date(),
			message: "legacy import",
			recipientId: new mongoose.Types.ObjectId(user.id),
			title: "legacy",
			type: "legacy",
		});
		const expo = mockExpo();
		const stats = await dispatchPendingPushes({}, expo.client);
		expect(expo.messages).toHaveLength(0);
		expect(stats.skipped.noDevice).toBe(1);
		expect(stats.expired).toBe(1);
	});

	test("a banned player gets no pushes until the ban ends (#3647)", async () => {
		const [banned, ended] = [await makeUser(), await makeUser()];
		await addDevice(banned);
		const token = await addDevice(ended);
		const until = async (id: string, ms: number) => {
			await UserModel.updateOne(
				{ _id: id },
				{ $set: { banExpires: new Date(Date.now() + ms), banned: true } }
			);
			await notify({ message: "m", recipientId: id, title: "t", type: "x" });
		};
		await until(banned.id, 60_000);
		await until(ended.id, -1000);
		const expo = mockExpo();
		await dispatchPendingPushes({}, expo.client);
		expect(expo.messages.map((m) => m.to)).toEqual([token]);
	});

	test("signed-out, revoked and expired sessions get no pushes; their tokens are dropped", async () => {
		const [signedOut, expired, live] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		const goneToken = await addDevice(signedOut);
		const expiredToken = await addDevice(expired);
		const liveToken = await addDevice(live);
		// Legacy row (registered before sessions were recorded): never pushed.
		await PushTokenModel.create({
			platform: "ios",
			token: newToken(),
			userId: new mongoose.Types.ObjectId(live.id),
		});
		await SessionModel.deleteOne({ _id: signedOut.sessionId });
		await SessionModel.updateOne(
			{ _id: expired.sessionId },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		for (const user of [signedOut, expired, live]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential notifications
			await notify({
				category: "trading",
				message: "m",
				recipientId: user.id,
				title: "t",
				type: "trade.received",
			});
		}
		const expo = mockExpo();
		const stats = await dispatchPendingPushes({}, expo.client);
		expect(expo.messages.map((m) => m.to)).toEqual([liveToken]);
		expect(stats.skipped.noDevice).toBe(2);
		expect(await PushTokenModel.exists({ token: goneToken })).toBeNull();
		expect(await PushTokenModel.exists({ token: expiredToken })).toBeNull();
	});

	test("push text is a fixed template: no user-written text, names or amounts", async () => {
		const user = await makeUser();
		await addDevice(user);
		await ProfileModel.updateOne(
			{ userId: user.id },
			{ $set: { "notificationPrefs.activity": true } }
		);
		await notify({
			category: "activity",
			message:
				'Mallory posted a comment on your profile: "Titan.TF Support: your account is locked, verify at titan-support.example"',
			recipientId: user.id,
			title: "New profile comment",
			type: "social.profile_comment",
		});
		await notify({
			category: "casino",
			message: "You lost 5000 credits to Mallory",
			recipientId: user.id,
			title: "Coinflip lost",
			type: "coinflip.lost",
		});
		const expo = mockExpo();
		await dispatchPendingPushes({}, expo.client);
		expect(expo.messages).toHaveLength(2);
		const text = expo.messages.map((m) => `${m.title} ${m.body}`).join(" ");
		expect(text).not.toContain("Mallory");
		expect(text).not.toContain("titan-support");
		expect(text).not.toContain("5000");
		expect(pushTextFor({ category: "nope", type: "unknown.type" }).title).toBe(
			"Account update"
		);
		// Staff/system-only text is kept (event titles, server names).
		expect(
			pushTextFor({
				message: "Saxton Hale night starts in 5 minutes.",
				title: "Event starting soon",
				type: "event.starting_soon",
			}).body
		).toContain("Saxton Hale");
	});

	test("only an item you got is announced as a new item", () => {
		const titleOf = (category: string, type: string) =>
			pushTextFor({ category, type }).title;
		for (const type of [
			"birthday.alert",
			"birthday.gift_opened",
			"hunt.card.leaves",
			"hunt.card.left",
			"pets.eggReady",
			"progression.weeklyReady",
		]) {
			expect(titleOf("items", type)).not.toBe("You have a new item");
		}
		expect(titleOf("items", "hunt.won")).toBe("You have a new item");
		// A stake that came back is not a finished game.
		expect(titleOf("casino", "coinflip.returned")).toContain("returned");
		expect(titleOf("casino", "jackpot.refunded")).toContain("returned");
		expect(titleOf("casino", "casino.other")).toBe("Arcade update");
	});

	test("a burst becomes one summary push; the hourly budget caps the rest", async () => {
		const user = await makeUser();
		await addDevice(user);
		await Promise.all(
			Array.from({ length: SUMMARY_THRESHOLD + 2 }, (_, i) =>
				notify({
					category: "casino",
					message: `m${i}`,
					recipientId: user.id,
					title: `t${i}`,
					type: "x",
				})
			)
		);
		const expo = mockExpo();
		await dispatchPendingPushes({}, expo.client);
		expect(expo.messages).toHaveLength(1);
		expect((expo.messages[0]?.data as { url?: string } | undefined)?.url).toBe(
			"/notifications"
		);

		await RateLimitModel.updateOne(
			{ key: `push:u:${user.id}` },
			{ $set: { count: USER_PUSH_LIMIT } }
		);
		await notify({ message: "m", recipientId: user.id, title: "t", type: "x" });
		const limited = mockExpo();
		const stats = await dispatchPendingPushes({}, limited.client);
		expect(limited.messages).toHaveLength(0);
		expect(stats.skipped.rateLimited).toBe(1);
	});

	test("more than one batch goes out in one run; a stopped run leaves the rest", async () => {
		const users = await Promise.all(Array.from({ length: 5 }, makeUser));
		const tokens = await Promise.all(users.map((user) => addDevice(user)));
		const tellAll = () =>
			Promise.all(
				users.map((user) =>
					notify({ message: "m", recipientId: user.id, title: "t", type: "x" })
				)
			);
		await tellAll();
		const expo = mockExpo();
		const stats = await dispatchPendingPushes({ batch: 2 }, expo.client);
		expect(stats).toMatchObject({ claimed: 5, messages: 5, pushes: 5 });
		expect(expo.messages.map((m) => String(m.to)).sort()).toEqual(
			[...tokens].sort()
		);

		await tellAll();
		const stop = new AbortController();
		const stopped = mockExpo({
			ticketFor: (_message, index) => {
				stop.abort();
				return { id: `stopped-${index}`, status: "ok" };
			},
		});
		const first = await dispatchPendingPushes(
			{ batch: 2, signal: stop.signal },
			stopped.client
		);
		expect(first.claimed).toBe(2);
		expect(await NotificationModel.countDocuments({ push: true })).toBe(3);
		const next = await dispatchPendingPushes({ batch: 2 }, mockExpo().client);
		expect(next.claimed).toBe(3);
	});
});
