// "Interested" over HTTP (#1922): who counts, the notice and where Join goes.
// The list of who wants to play what: ./interested-list.test.ts. When it ends
// by joining or leaving a server: services/servers/interested/ends.test.ts.
import { describe, expect, test } from "bun:test";
import {
	INTERESTED_MAX,
	INTERESTED_MS,
	INTERESTED_NEEDED,
	type InterestedJoin,
	type InterestedState,
} from "@hype/contracts/interested";

import {
	call,
	codeOf,
	makeUser,
	type TestUser,
} from "../market/testing/posts-http";

const {
	GameServerModel,
	MISSION,
	MODE,
	NotificationModel,
	ProfileModel,
	SLOTS,
	ServerInterestModel,
	UserModel,
	clearCache,
	join,
	leave,
	live,
	makeMvmServer,
	makeServer,
	makeUsers,
	mongoose,
	noticesOf,
	post,
	press,
	pressAll,
	read,
	setFlag,
	strangers,
	told,
	setupInterested,
} = await import("./testing/interested-http");

setupInterested();

describe("who is interested", () => {
	test("anyone can read it, only a signed-in player without a ban presses", async () => {
		await makeServer();
		const [user, banned] = (await makeUsers(2)) as [TestUser, TestUser];
		expect(await read(MODE)).toMatchObject({
			available: true,
			count: 0,
			mine: false,
			people: [],
			title: "Dustbowl",
			until: null,
		});
		expect((await post(MODE)).status).toBe(401);
		await UserModel.updateOne({ _id: banned.id }, { $set: { banned: true } });
		expect((await post(MODE, banned)).status).toBe(403);
		expect((await post("mode:Not A Mode", user)).status).toBe(400);
		const none = await post("mode:nothing-like-it", user);
		expect(none.status).toBe(409);
		expect(await codeOf(none)).toBe("INTERESTED_UNAVAILABLE");
		expect((await read("mode:nothing-like-it")).available).toBe(false);
		expect(await ServerInterestModel.countDocuments()).toBe(0);
	});

	test("pressing twice at once counts once, and it can be switched off", async () => {
		await makeServer();
		const user = await makeUser();
		await pressAll(MODE, [user, user]);
		const state = await press(MODE, user);
		expect(state).toMatchObject({ count: 1, hidden: 0, mine: true });
		expect(state.people.map(({ steamId }) => steamId)).toEqual([user.steamId]);
		const left = new Date(state.until ?? 0).getTime() - Date.now();
		expect(left).toBeGreaterThan(INTERESTED_MS - 60_000);
		expect(left).toBeLessThanOrEqual(INTERESTED_MS);
		expect(await leave(MODE, user)).toMatchObject({
			count: 0,
			mine: false,
			until: null,
		});
	});

	test("a private profile is counted, never named", async () => {
		await makeServer();
		const [open, shy] = (await makeUsers(2)) as [TestUser, TestUser];
		await ProfileModel.updateOne(
			{ userId: shy.id },
			{ $set: { "settings.privateProfile": true } }
		);
		await pressAll(MODE, [open, shy]);
		const res = await call(
			"GET",
			`/servers/interested?target=${encodeURIComponent(MODE)}`,
			{ user: open }
		);
		const text = await res.text();
		expect(text).not.toContain(shy.steamId);
		const state = JSON.parse(text) as InterestedState;
		expect(state).toMatchObject({ count: 2, hidden: 1 });
		expect(state.people.map(({ steamId }) => steamId)).toEqual([open.steamId]);
	});

	test("it ends by itself after its time", async () => {
		await makeServer();
		const users = await makeUsers(INTERESTED_NEEDED);
		const last = users.at(-1) as TestUser;
		await pressAll(MODE, users.slice(0, -1));
		await ServerInterestModel.updateMany(
			{},
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		expect((await read(MODE)).count).toBe(0);
		// Ended interest does not help to fill a game either.
		expect((await press(MODE, last)).count).toBe(1);
		expect(await NotificationModel.countDocuments()).toBe(0);
	});

	test("not for a server the player is on, and not for everything at once", async () => {
		const [playing, eager] = (await makeUsers(2)) as [TestUser, TestUser];
		const id = await makeServer({ steamIds: [playing.steamId] });
		const on = await post(`server:${id}`, playing);
		expect(on.status).toBe(409);
		expect(await codeOf(on)).toBe("INTERESTED_PLAYING");

		await ServerInterestModel.create(
			Array.from({ length: INTERESTED_MAX }, (_, n) => ({
				createdAt: new Date(),
				expiresAt: new Date(Date.now() + INTERESTED_MS),
				steamId: eager.steamId,
				target: `mode:other-${n}`,
				userId: eager.id,
			}))
		);
		const more = await post(MODE, eager);
		expect(more.status).toBe(409);
		expect(await codeOf(more)).toBe("INTERESTED_TOO_MANY");
		await leave("mode:other-0", eager);
		expect((await press(MODE, eager)).mine).toBe(true);
	});
});

describe("the notice", () => {
	test("goes to all of them when enough are interested, not before", async () => {
		const id = await makeServer();
		const target = `server:${id}`;
		const users = await makeUsers(INTERESTED_NEEDED);
		await pressAll(target, users.slice(0, -1));
		expect(await told(users)).toEqual(users.map(() => 0));
		const { title } = await press(target, users.at(-1) as TestUser);
		expect(await told(users)).toEqual(users.map(() => 1));
		const [notice] = await noticesOf(users[0] as TestUser);
		expect(notice?.title).toBe(`Enough players for ${title}`);
		expect(notice?.payload).toMatchObject({
			href: `/servers?join=${encodeURIComponent(target)}`,
			target,
		});
	});

	test("is sent once when the last ones press at the same moment", async () => {
		await makeServer();
		const users = await makeUsers(INTERESTED_NEEDED + 1);
		await pressAll(MODE, users.slice(0, INTERESTED_NEEDED - 1));
		await pressAll(MODE, users.slice(INTERESTED_NEEDED - 1));
		expect(await told(users)).toEqual(users.map(() => 1));
	});

	test("who comes later gets one of their own, the others no second", async () => {
		await makeServer();
		const users = await makeUsers(INTERESTED_NEEDED + 1);
		const late = users.at(-1) as TestUser;
		await pressAll(MODE, users.slice(0, -1));
		await press(MODE, late);
		await press(MODE, late);
		expect(await told(users)).toEqual(users.map(() => 1));
	});
});

describe("where Join goes", () => {
	test("needs a sign-in", async () => {
		const res = await call(
			"GET",
			`/servers/interested/join?target=${encodeURIComponent(MODE)}`
		);
		expect(res.status).toBe(401);
	});

	test("everybody goes to the fullest server with a free place", async () => {
		const [one, two] = (await makeUsers(2)) as [TestUser, TestUser];
		await makeServer();
		const busy = await makeServer({
			hostname: "[SG] Dustbowl #2",
			steamIds: strangers(3, 100),
		});
		const packed = await makeServer({
			hostname: "[SG] Dustbowl #3",
			steamIds: strangers(SLOTS, 200),
		});
		const answers = await Promise.all([join(MODE, one), join(MODE, two)]);
		expect(answers[0]).toMatchObject({ state: "ready", title: "Dustbowl" });
		expect(answers[1]).toEqual(answers[0] as InterestedJoin);
		const server = await GameServerModel.findById(busy).lean();
		expect(answers[0]?.connectUrl).toContain(server?.address ?? "no address");

		expect((await join(`server:${packed}`, one)).state).toBe("full");
		await live(busy, { steamIds: [one.steamId] });
		expect((await join(MODE, one)).state).toBe("none");
		expect((await join("mode:gone", one)).state).toBe("none");
	});

	test("a mission no server runs is started once, then all go there", async () => {
		const id = await makeMvmServer();
		const [first, second] = (await makeUsers(2)) as [TestUser, TestUser];
		const states = await pressAll(MISSION, [first, second]);
		expect(states[0]?.available).toBe(true);
		expect(await join(MISSION, first)).toMatchObject({
			play: { kind: "mission", mission: "mvm_decoy_advanced2" },
			state: "start",
		});

		const asked = await call("POST", "/servers/challenge", {
			body: {
				target: {
					kind: "mission",
					map: "mvm_decoy",
					mission: "mvm_decoy_advanced2",
				},
				title: "Disk Deletion",
			},
			user: first,
		});
		expect(asked.status).toBe(200);
		expect((await join(MISSION, second)).state).toBe("starting");

		await live(id, {
			hostname: "MvM #1",
			map: "mvm_decoy",
			mission: "advanced2",
		});
		expect((await join(MISSION, second)).state).toBe("ready");
	});

	test("with Challenge now switched off a mission is not started", async () => {
		await makeMvmServer();
		const user = await makeUser();
		await setFlag("challengeNow", false, new mongoose.Types.ObjectId());
		clearCache();
		expect((await join(MISSION, user)).state).toBe("none");
	});
});
