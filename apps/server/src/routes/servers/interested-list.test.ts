// Who wants to play what over HTTP (titantf/titan#2202): the list with the
// queue and the parties in it, maps, and a full MvM team.
import { describe, expect, test } from "bun:test";
import {
	INTERESTED_NEEDED,
	MVM_TEAM,
	type PickTargets,
} from "@hype/contracts/interested";

import { call, makeUser, type TestUser } from "../market/testing/posts-http";

const {
	GameServerModel,
	MAP,
	MISSION,
	MODE,
	answer,
	clearCache,
	join,
	leave,
	list,
	makeMvmServer,
	makeServer,
	makeUsers,
	party,
	press,
	pressAll,
	queue,
	read,
	told,
	setupInterested,
} = await import("./testing/interested-http");

setupInterested();

describe("the list of who wants to play what (#2202)", () => {
	test("is empty until somebody wants something, and names no single server", async () => {
		const id = await makeServer();
		const user = await makeUser();
		expect(await list()).toEqual([]);
		await press(`server:${id}`, user);
		expect(await list()).toEqual([]);
		await press(MODE, user);
		expect(await list(user)).toMatchObject([
			{ count: 1, kind: "mode", mine: true, on: "pick", target: MODE },
		]);
		expect(await list()).toMatchObject([
			{ count: 1, mine: false, on: null, target: MODE },
		]);
	});

	test("one row holds who pressed, who queues and a party, each player once", async () => {
		await makeServer();
		const [fan, waiting, leader, guest] = (await makeUsers(4)) as [
			TestUser,
			TestUser,
			TestUser,
			TestUser,
		];
		await pressAll(MODE, [fan, waiting]);
		expect((await queue(waiting, MODE)).status).toBe(200);
		const made = await party("", leader, { target: MODE });
		await party("/join", guest, { code: made?.code });
		clearCache();
		expect(await list()).toMatchObject([
			{ count: 4, needed: INTERESTED_NEEDED, on: null, target: MODE },
		]);
		const [mine] = await list(fan);
		expect(mine?.party).toMatchObject({ count: 2, id: made?.id });
		expect((await list(waiting))[0]?.on).toBe("queue");
		const [theirs] = await list(guest);
		expect(theirs).toMatchObject({ mine: false, on: "party", party: null });
	});

	test("the own rows come first, then the ones that need the fewest", async () => {
		await makeServer();
		await makeMvmServer();
		const [one, two] = (await makeUsers(2)) as [TestUser, TestUser];
		await pressAll(MODE, [one, two]);
		await press(MAP, one);
		expect((await list()).map(({ target }) => target)).toEqual([MODE, MAP]);
		await leave(MODE, one);
		expect((await list(one)).map(({ target }) => target)).toEqual([MAP, MODE]);
	});

	test("what no server can run any more is not listed", async () => {
		const id = await makeServer();
		await press(MODE, await makeUser());
		await GameServerModel.updateOne({ _id: id }, { $set: { enabled: false } });
		clearCache();
		expect(await list()).toEqual([]);
	});
});

describe("a map and a full team (#2202)", () => {
	test("an MvM map wants six players and starts with Challenge now", async () => {
		await makeMvmServer();
		const users = await makeUsers(MVM_TEAM);
		await pressAll(MAP, users.slice(0, -1));
		expect(await read(MAP)).toMatchObject({
			available: true,
			href: "/maps/mvm_decoy",
			kind: "map",
			needed: MVM_TEAM,
		});
		expect(await told(users)).toEqual(users.map(() => 0));
		await press(MAP, users.at(-1) as TestUser);
		expect(await told(users)).toEqual(users.map(() => 1));
		const first = users[0] as TestUser;
		const { play, state, title } = await join(MAP, first);
		expect(state).toBe("start");
		const asked = await call("POST", "/servers/challenge", {
			body: { target: play, title, wants: MAP },
			user: first,
		});
		expect(asked.status).toBe(200);
		expect((await join(MAP, users[1] as TestUser)).state).toBe("starting");
		expect((await read(MAP, first)).on).toBe("challenge");
	});

	test("who joins a party for it helps to fill the team", async () => {
		await makeMvmServer();
		const users = await makeUsers(MVM_TEAM);
		const [leader, guest, ...fans] = users as [
			TestUser,
			TestUser,
			...TestUser[],
		];
		await pressAll(MISSION, fans);
		const made = await party("", leader, { target: MISSION });
		expect(made).toMatchObject({
			challenge: { kind: "mission", map: "mvm_decoy" },
			size: MVM_TEAM,
		});
		expect(await told(fans)).toEqual(fans.map(() => 0));
		clearCache();
		await party("/join", guest, { code: made?.code });
		expect(await told(fans)).toEqual(fans.map(() => 1));
		expect(await told([leader, guest])).toEqual([0, 0]);
	});

	test("everything that can be picked, with a tip of each kind", async () => {
		await makeServer();
		await makeMvmServer();
		const { items, tips } = await answer<PickTargets>(
			await call("GET", "/servers/interested/targets", {})
		);
		const keys = items.map(({ key }) => key);
		expect(keys).toContain(MODE);
		expect(keys).toContain(MAP);
		expect(keys).toContain(MISSION);
		expect(tips.every((tip) => keys.includes(tip))).toBe(true);
	});
});
