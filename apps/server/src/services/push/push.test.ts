// Mobile push: device routes and preferences. The Expo sender:
// push-sender.test.ts. The notification → push dispatcher:
// push-dispatch.test.ts. Seeding alerts: seeding-alerts.test.ts. Event
// reminders: event-reminders.test.ts. What each switch covers: prefs.test.ts.
import { describe, expect, test } from "bun:test";

import {
	call,
	errorCode,
	makeUser,
	newToken,
	registerPushSuite,
	signIn,
} from "./push.fixtures";

const { MAX_PUSH_TOKENS_PER_USER, PUSH_CATEGORIES } = await import(
	"@hype/contracts/push"
);
const { NOTIFICATION_CATEGORIES, ProfileModel, PushTokenModel, SessionModel } =
	await import("@hype/db");
const { prefsUpdate, resolvePrefs } = await import("./prefs");

registerPushSuite();

/* --------------------------------- contracts ------------------------------ */

test("push categories mirror the notification categories", () => {
	expect([...PUSH_CATEGORIES].sort()).toEqual(
		[...NOTIFICATION_CATEGORIES].sort()
	);
});

/* ------------------------------- device routes ----------------------------- */

describe("POST/DELETE /api/core/push-tokens", () => {
	test("requires a signed-in user", async () => {
		const res = await call("POST", "/api/core/push-tokens", null, {
			platform: "ios",
			token: newToken(),
		});
		expect(res.status).toBe(401);
	});

	test("rejects tokens that are not Expo push tokens", async () => {
		const user = await makeUser();
		for (const token of [
			"abc",
			"ExponentPushToken[]",
			"FCM:xyz",
			"ExponentPushToken[a b]",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential requests
			const res = await call("POST", "/api/core/push-tokens", user, {
				platform: "android",
				token,
			});
			expect(res.status).toBe(400);
		}
		const badPlatform = await call("POST", "/api/core/push-tokens", user, {
			platform: "web",
			token: newToken(),
		});
		expect(badPlatform.status).toBe(400);
	});

	test("registering is an upsert and never returns the token", async () => {
		const user = await makeUser();
		const token = newToken();
		const first = await call("POST", "/api/core/push-tokens", user, {
			deviceName: "Pixel 9",
			platform: "android",
			token,
		});
		expect(first.status).toBe(200);
		const body = (await first.json()) as {
			device: { id: string; deviceName: string };
			evicted: number;
		};
		expect(body.device.deviceName).toBe("Pixel 9");
		expect(JSON.stringify(body)).not.toContain(token);
		const again = await call("POST", "/api/core/push-tokens", user, {
			platform: "android",
			token,
		});
		expect(again.status).toBe(200);
		expect(((await again.json()) as { device: { id: string } }).device.id).toBe(
			body.device.id
		);
		expect(await PushTokenModel.countDocuments({ token })).toBe(1);
		const list = await call("GET", "/api/core/push-tokens", user);
		const { items, nextCursor } = (await list.json()) as {
			items: unknown[];
			nextCursor: unknown;
		};
		expect(items).toHaveLength(1);
		expect(nextCursor).toBeNull();
		expect(JSON.stringify(items)).not.toContain(token);
	});

	test("registering binds the token to the calling session", async () => {
		const user = await makeUser();
		const token = newToken();
		await call("POST", "/api/core/push-tokens", user, {
			platform: "ios",
			token,
		});
		const row = await PushTokenModel.findOne({ token }).lean();
		expect(String(row?.sessionId)).toBe(user.sessionId);
	});

	test("a token cannot be taken from an account still signed in on it", async () => {
		const [victim, attacker] = [await makeUser(), await makeUser()];
		const token = newToken();
		await call("POST", "/api/core/push-tokens", victim, {
			platform: "ios",
			token,
		});
		const hijack = await call("POST", "/api/core/push-tokens", attacker, {
			platform: "ios",
			token,
		});
		expect(hijack.status).toBe(409);
		expect(await errorCode(hijack)).toBe("PUSH_TOKEN_IN_USE");
		const row = await PushTokenModel.findOne({ token }).lean();
		expect(String(row?.userId)).toBe(victim.id);
	});

	test("a device that switches accounts moves once the old session ended", async () => {
		const [a, b] = [await makeUser(), await makeUser()];
		const token = newToken();
		await call("POST", "/api/core/push-tokens", a, { platform: "ios", token });
		// a signed out (session deleted) without the DELETE reaching the server.
		await SessionModel.deleteOne({ _id: a.sessionId });
		const moved = await call("POST", "/api/core/push-tokens", b, {
			platform: "ios",
			token,
		});
		expect(moved.status).toBe(200);
		const row = await PushTokenModel.findOne({ token }).lean();
		expect(String(row?.userId)).toBe(b.id);
		expect(String(row?.sessionId)).toBe(b.sessionId);
		expect(await PushTokenModel.countDocuments({ userId: a.id })).toBe(0);
	});

	test(`keeps at most ${MAX_PUSH_TOKENS_PER_USER} devices (least recently used dropped)`, async () => {
		const user = await makeUser();
		const tokens = Array.from(
			{ length: MAX_PUSH_TOKENS_PER_USER + 2 },
			newToken
		);
		let evicted = 0;
		for (const token of tokens) {
			// biome-ignore lint/performance/noAwaitInLoops: order defines recency
			const res = await call("POST", "/api/core/push-tokens", user, {
				platform: "android",
				token,
			});
			evicted += ((await res.json()) as { evicted: number }).evicted;
			await new Promise((resolve) => setTimeout(resolve, 2));
		}
		expect(evicted).toBe(2);
		const left = await PushTokenModel.find({ userId: user.id }).lean();
		expect(left).toHaveLength(MAX_PUSH_TOKENS_PER_USER);
		const kept = new Set(left.map((t) => t.token));
		expect(kept.has(tokens[0] ?? "")).toBe(false);
		expect(kept.has(tokens[1] ?? "")).toBe(false);
		expect(kept.has(tokens.at(-1) ?? "")).toBe(true);
	});

	test("DELETE by token or id only touches the caller's devices", async () => {
		const [owner, other] = [await makeUser(), await makeUser()];
		const token = newToken();
		const created = await call("POST", "/api/core/push-tokens", owner, {
			platform: "ios",
			token,
		});
		const { device } = (await created.json()) as { device: { id: string } };
		const foreign = await call(
			"DELETE",
			`/api/core/push-tokens/${encodeURIComponent(token)}`,
			other
		);
		expect(((await foreign.json()) as { removed: boolean }).removed).toBe(
			false
		);
		const byId = await call(
			"DELETE",
			`/api/core/push-tokens/${device.id}`,
			other
		);
		expect(((await byId.json()) as { removed: boolean }).removed).toBe(false);
		const mine = await call(
			"DELETE",
			`/api/core/push-tokens/${encodeURIComponent(token)}`,
			owner
		);
		expect(((await mine.json()) as { removed: boolean }).removed).toBe(true);
		const twice = await call(
			"DELETE",
			`/api/core/push-tokens/${encodeURIComponent(token)}`,
			owner
		);
		expect(twice.status).toBe(200);
		expect(((await twice.json()) as { removed: boolean }).removed).toBe(false);
	});
});

describe("a phone removed from another device (#4902)", () => {
	type Phone = Awaited<ReturnType<typeof makeUser>>;
	const register = async (phone: Phone, token: string, turnOn?: boolean) => {
		const res = await call("POST", "/api/core/push-tokens", phone, {
			platform: "android",
			token,
			turnOn,
		});
		expect(res.status).toBe(200);
		return (await res.json()) as { device: { id: string }; removed?: boolean };
	};
	const listed = async (phone: Phone) => {
		const res = await call("GET", "/api/core/push-tokens", phone);
		const { items } = (await res.json()) as { items: { id: string }[] };
		return items.map((item) => item.id);
	};
	const remove = async (phone: Phone, id: string) => {
		const res = await call("DELETE", `/api/core/push-tokens/${id}`, phone);
		return ((await res.json()) as { removed: boolean }).removed;
	};
	/** A phone of a player, removed by the player's other phone. */
	const removedPhone = async () => {
		const phone = await makeUser();
		const other = await signIn(phone);
		const token = newToken();
		const { device } = await register(phone, token, true);
		expect(await remove(other, device.id)).toBe(true);
		expect(await remove(other, device.id)).toBe(false);
		return { other, phone, token };
	};

	test("stays removed when its app starts, also with a new token", async () => {
		const { other, phone, token } = await removedPhone();
		expect((await register(phone, token, false)).removed).toBe(true);
		expect((await register(phone, newToken(), false)).removed).toBe(true);
		expect(await listed(other)).toEqual([]);
	});

	test("comes back when the player turns push on there", async () => {
		const { other, phone } = await removedPhone();
		const token = newToken();
		const { device, removed } = await register(phone, token, true);
		expect(removed).toBeUndefined();
		expect(await listed(other)).toEqual([device.id]);
		expect((await register(phone, token, false)).removed).toBeUndefined();
	});

	test("comes back when the player signs in there again", async () => {
		const { phone, token } = await removedPhone();
		const again = await signIn(phone);
		const { device, removed } = await register(again, token, false);
		expect(removed).toBeUndefined();
		expect(await listed(again)).toEqual([device.id]);
	});

	test("an app that does not say who asked registers as before", async () => {
		const { phone, token } = await removedPhone();
		const { device } = await register(phone, token);
		expect(await listed(phone)).toEqual([device.id]);
	});

	test("a phone that removes itself leaves nothing behind", async () => {
		const phone = await makeUser();
		const token = newToken();
		const { device } = await register(phone, token, true);
		expect(await remove(phone, device.id)).toBe(true);
		expect(await PushTokenModel.countDocuments({ token })).toBe(0);
	});
});

/* ------------------------------- preferences ------------------------------ */

describe("notification preferences", () => {
	test("defaults: everything on except Activity, no quiet hours, no quoted text", async () => {
		const user = await makeUser();
		const res = await call("GET", "/api/core/settings/notifications", user);
		expect(res.status).toBe(200);
		const prefs = (await res.json()) as ReturnType<typeof resolvePrefs>;
		expect(prefs.push).toBe(true);
		expect(prefs.eventReminders).toBe(true);
		expect(prefs.guildGiveaways).toBe(true);
		expect(prefs.launcher).toBe(true);
		expect(prefs.launcherQuietInGame).toBe(true);
		expect(prefs.newVotes).toBe(true);
		expect(prefs.voteResults).toBe(true);
		expect(prefs.wishlistBack).toBe(true);
		expect(prefs.wishlistSale).toBe(true);
		expect(prefs.showPrivateText).toBe(false);
		expect(prefs.stormReminders).toBe(false);
		const { activity, ...others } = prefs.categories;
		expect(activity).toBe(false);
		expect(Object.values(others).every(Boolean)).toBe(true);
		expect(Object.keys(prefs.categories).sort()).toEqual(
			[...PUSH_CATEGORIES].sort()
		);
		expect(prefs.quietHours.enabled).toBe(false);
	});

	test("PATCH updates only the given fields and validates time zones", async () => {
		const user = await makeUser();
		const res = await call("PATCH", "/api/core/settings/notifications", user, {
			categories: { forum: false },
			eventReminders: false,
			newVotes: false,
			quietHours: { enabled: true, timezone: "Europe/Berlin" },
			stormReminders: true,
			wishlistSale: false,
		});
		expect(res.status).toBe(200);
		const prefs = (await res.json()) as ReturnType<typeof resolvePrefs>;
		expect(prefs.categories.forum).toBe(false);
		expect(prefs.categories.trading).toBe(true);
		expect(prefs.eventReminders).toBe(false);
		expect(prefs.stormReminders).toBe(true);
		expect(prefs.newVotes).toBe(false);
		expect(prefs.voteResults).toBe(true);
		expect(prefs.wishlistBack).toBe(true);
		expect(prefs.wishlistSale).toBe(false);
		expect(prefs.push).toBe(true);
		expect(prefs.quietHours).toEqual({
			enabled: true,
			end: 480,
			start: 1320,
			timezone: "Europe/Berlin",
		});
		const bad = await call("PATCH", "/api/core/settings/notifications", user, {
			quietHours: { timezone: "Mars/Olympus" },
		});
		expect(bad.status).toBe(400);
		const badMinute = await call(
			"PATCH",
			"/api/core/settings/notifications",
			user,
			{ quietHours: { start: 1440 } }
		);
		expect(badMinute.status).toBe(400);
	});

	test("quiet hours answer the zone of Settings > General", async () => {
		const user = await makeUser();
		await ProfileModel.updateOne(
			{ userId: user.id },
			{ $set: { "settings.timezone": "Asia/Tokyo" } }
		);
		const res = await call("PATCH", "/api/core/settings/notifications", user, {
			quietHours: { enabled: true, timezone: "Europe/Berlin" },
		});
		const prefs = (await res.json()) as ReturnType<typeof resolvePrefs>;
		expect(prefs.quietHours.timezone).toBe("Asia/Tokyo");
	});

	test("Activity starts off until the player sets it, also on old profiles", async () => {
		// Old profiles stored `true` for every category as a schema default.
		expect(
			resolvePrefs({ categories: { activity: true } }).categories.activity
		).toBe(false);
		const user = await makeUser();
		const res = await call("PATCH", "/api/core/settings/notifications", user, {
			categories: { activity: true },
			launcher: false,
			showPrivateText: true,
		});
		const prefs = (await res.json()) as ReturnType<typeof resolvePrefs>;
		expect(prefs.categories.activity).toBe(true);
		expect(prefs.launcher).toBe(false);
		expect(prefs.showPrivateText).toBe(true);
		expect(prefs.push).toBe(true);
		expect(prefsUpdate({ categories: { activity: false } })).toEqual({
			"notificationPrefs.activity": false,
		});
	});
});
