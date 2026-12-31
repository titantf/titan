// The levels of boosted servers (#6311): what the game gets, and who is told.
import { describe, expect, spyOn, test } from "bun:test";
import { log } from "evlog";

import type { TestUser } from "../market/testing/posts-http";
import {
	backdate,
	DAY,
	gameServer,
	HOUR,
	list,
	makeMember,
	makeServer,
	mine,
	type ObjectId,
	put,
	setPlus,
	setupBoosts,
} from "./testing/boosts-http";

const { GameServerModel, NotificationModel } = await import("@hype/db");
const { seedLive } = await import("../../services/servers/live-state/testing");
const { settleServerBoostLevels } = await import(
	"../../services/servers/boosts/levels"
);
const { buildBoostsSection, clearBoostCache } = await import(
	"../../services/game/economy/boosts"
);

setupBoosts();

describe("levels (#6311)", () => {
	/** `count` members with one boost each on the server. */
	async function boostWith(server: ObjectId, count: number) {
		const members: TestUser[] = [];
		while (members.length < count) {
			// biome-ignore lint/performance/noAwaitInLoops: placed one after the other
			const member = await makeMember();
			await mine(put(member, 1, server));
			members.push(member);
		}
		return members;
	}
	const section = async (server: ObjectId) => {
		clearBoostCache();
		return await buildBoostsSection(await gameServer(server));
	};
	const told = (user: TestUser) =>
		NotificationModel.countDocuments({
			recipientId: user.id,
			type: "boost.level",
		});

	test("four boosts are Level 2: more XP, chat marks, a nomination", async () => {
		const server = await makeServer();
		const members = await boostWith(server, 3);
		expect((await section(server)).server).toMatchObject({
			boosts: 3,
			chatMarks: [],
			level: 1,
			missing: 1,
			nextLevel: 2,
			nominations: 0,
		});
		const [last] = await boostWith(server, 1);
		const now = await section(server);
		expect(now.xp.event.bonusPct).toBe(25);
		expect(now.server).toMatchObject({
			boosts: 4,
			dropsPerHour: 0,
			level: 2,
			missing: 4,
			nextLevel: 3,
			nominations: 1,
			thanks: [],
		});
		expect(now.server.chatMarks.toSorted()).toEqual(
			[...members, last as TestUser].map((user) => user.steamId).toSorted()
		);
		const [shown] = await list();
		expect(shown).toMatchObject({ level: 2, mode: "play" });
	});

	test("eight boosts are Level 3; losing one takes its perks away", async () => {
		const server = await makeServer();
		const members = await boostWith(server, 8);
		const top = await section(server);
		expect(top.xp.event.bonusPct).toBe(30);
		expect(top.server).toMatchObject({
			dropsPerHour: 1,
			level: 3,
			missing: 0,
			nextLevel: 0,
			nextPerks: [],
		});
		expect(top.server.thanks).toHaveLength(8);

		await mine(put(members[0] as TestUser, 1, null));
		const less = await section(server);
		expect(less.server).toMatchObject({
			dropsPerHour: 0,
			level: 2,
			missing: 1,
			thanks: [],
		});
		expect(less.server.rev).not.toBe(top.server.rev);
		expect(less.xp.event.bonusPct).toBe(25);
	});

	test("the level stays when the 48 hours of extra XP are over", async () => {
		const server = await makeServer();
		const [member] = await boostWith(server, 1);
		await backdate(member as TestUser, 49 * HOUR);
		const now = await section(server);
		expect(now.server).toMatchObject({ level: 1, xpEndsAt: 0 });
		expect(now.xp.event.active).toBe(false);
	});

	test("two boosts at the same moment: the right level, told once", async () => {
		const server = await makeServer();
		const early = await boostWith(server, 2);
		const late = [await makeMember(), await makeMember()];
		await Promise.all(late.map((user) => mine(put(user, 1, server))));
		expect((await section(server)).server.level).toBe(2);
		// Level 1 came with the first boost, Level 2 with the last.
		const counts = await Promise.all([...early, ...late].map(told));
		expect(counts).toEqual([2, 1, 1, 1]);
		expect(await settleServerBoostLevels()).toEqual([]);
	});

	test("a boost placed while the job runs: the level stays, told once", async () => {
		const server = await makeServer();
		await boostWith(server, 3);
		let late: TestUser[] = [];
		// The job reads its servers first: the fourth boost comes right then.
		const find = spyOn(GameServerModel, "find").mockImplementationOnce((() => ({
			select: () => ({
				lean: async () => {
					late = await boostWith(server, 1);
					return await GameServerModel.find({ _id: server }).lean();
				},
			}),
		})) as never);
		try {
			expect(await settleServerBoostLevels()).toEqual([]);
			expect(late).toHaveLength(1);
			expect(await settleServerBoostLevels()).toEqual([]);
			expect(await told(late[0] as TestUser)).toBe(1);
		} finally {
			find.mockRestore();
		}
	});

	test("the log line leaves the logger's own `level` alone", async () => {
		const info = spyOn(log, "info");
		try {
			await boostWith(await makeServer(), 1);
			const lines = (info.mock.calls as unknown[][])
				.map(([line]) => line as Record<string, unknown>)
				.filter((line) => line.action === "server_boost.level");
			expect(lines).toHaveLength(1);
			expect(lines[0]).toMatchObject({ boosts: 1, from: 0, to: 1 });
			// A number here made the live job fail after it had told everybody.
			expect(lines[0]).not.toHaveProperty("level");
		} finally {
			info.mockRestore();
		}
	});

	test("Titan+ that ends or starts changes the level with no boost placed", async () => {
		const server = await makeServer();
		const members = await boostWith(server, 4);
		const sleeper = members[0] as TestUser;
		const before = await told(sleeper);
		await setPlus(sleeper, -HOUR);
		expect(await settleServerBoostLevels()).toMatchObject([
			{ boosts: 3, from: 2, level: 1 },
		]);
		expect(await told(sleeper)).toBe(before);
		await setPlus(sleeper, DAY);
		expect(await settleServerBoostLevels()).toMatchObject([
			{ boosts: 4, from: 1, level: 2 },
		]);
		expect(await told(sleeper)).toBe(before + 1);
	});

	test("dodgeball gets more XP in place of the supply drop", async () => {
		const server = await makeServer();
		await seedLive(server, {
			hostname: "Dodgeball",
			map: "tfdb_spacebox",
			slots: 24,
		});
		await boostWith(server, 8);
		const now = await section(server);
		expect(now.server.dropsPerHour).toBe(0);
		expect(now.xp.event.bonusPct).toBe(35);
	});
});
