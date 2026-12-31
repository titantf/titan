// HTTP tests for the tasks on a picked guild contract (#1655): each member
// reads their own progress, and only this week's answer carries it. The page
// reads the roster and the contracts once (#1459).
import { describe, expect, spyOn, test } from "bun:test";

import {
	call,
	crew,
	db,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { WEEK_MS, weekStart } = await import("@hype/contracts/guilds-week");
const { guildContractWeek, pickGuildContract } = await import(
	"../services/guilds/contracts"
);
const { barsFrom, pointsOf, rosterOf, toDtos, weekRow } = await import(
	"../services/guilds/contract-bars"
);
const { oid } = await import("../services/guilds/guards");

const {
	ContractModel,
	ContractRunModel,
	ContractTaskModel,
	GuildContractWeekModel,
	GuildMemberModel,
} = db;

registerGuildTestDb();

interface RunBody {
	status: string | null;
	taken?: number;
	tasks: { goal: number; label: string | null; progress: number }[];
}

interface WeekBody {
	contracts: { run?: RunBody }[];
}

/** A run in short: its status, then "task progress/goal" per task. */
const seen = (run: RunBody | undefined): string[] =>
	run
		? [
				run.status ?? "not taken",
				...run.tasks.map((t) => `${t.label} ${t.progress}/${t.goal}`),
			]
		: [];

describe("the tasks of a picked contract", () => {
	test("it says how often the viewer took it this week (#4303)", async () => {
		const { guild, member, officer } = await crew();
		const contract = await ContractModel.create({
			enabled: true,
			name: "Again",
		});
		const id = String(contract._id);
		await ContractTaskModel.create({
			contractId: id,
			description: "Kills",
			goal: 10,
		});
		const start = weekStart(Date.now());
		// Picked an hour into the week: a take from before it counts too.
		await pickGuildContract(officer, guild.tag, id, start + 3_600_000);
		const took = (status: "abandoned" | "rewarded", at: number) => ({
			acceptedAt: new Date(at),
			completedAt: new Date(at + 1),
			contractId: id,
			status,
			steamId: member.steamId,
			userId: member.id,
		});
		await ContractRunModel.create([
			took("rewarded", start - 1),
			took("rewarded", start),
			took("abandoned", start + 3_600_001),
			took("rewarded", start + 3_600_002),
		]);
		const takenBy = async (user: TestUser) => {
			const week = await guildContractWeek(guild.tag, user, start + 7_200_000);
			return week.contracts[0]?.run?.taken;
		};
		expect(await takenBy(member)).toBe(2);
		expect(await takenBy(officer)).toBe(0);
	});

	test("the tasks carry the viewer's own progress (#1655)", async () => {
		const { guild, member, officer, owner } = await crew();
		const contract = await ContractModel.create({
			enabled: true,
			name: "Two tasks",
		});
		const id = String(contract._id);
		await ContractTaskModel.create([
			{ contractId: id, description: "Kills", goal: 10 },
			{ contractId: id, description: "Wins", goal: 4 },
		]);
		const pickedAt = weekStart(Date.now());
		await pickGuildContract(officer, guild.tag, id, pickedAt);
		const active = await ContractRunModel.create({
			acceptedAt: new Date(pickedAt),
			contractId: id,
			status: "active",
			steamId: member.steamId,
			userId: member.id,
		});
		const mine = { contractId: id, runId: active._id };
		await ContractTaskModel.create([
			{ ...mine, description: "Kills", goal: 10, progress: 7 },
			{ ...mine, description: "Wins", goal: 4, progress: 1 },
		]);
		// A finished run whose task rows are gone reads as done.
		await ContractRunModel.create({
			acceptedAt: new Date(pickedAt),
			contractId: id,
			status: "rewarded",
			steamId: owner.steamId,
			userId: owner.id,
		});
		const read = async (user: TestUser, path = "contracts") => {
			const res = await call("GET", `/${guild.tag}/${path}`, user);
			expect(res.status).toBe(200);
			const { contracts } = (await res.json()) as WeekBody;
			expect(contracts).toHaveLength(1);
			return seen(contracts[0]?.run);
		};
		expect(await read(member)).toEqual(["active", "Kills 7/10", "Wins 1/4"]);
		expect(await read(owner)).toEqual(["rewarded", "Kills 10/10", "Wins 4/4"]);
		// Nobody else's progress: the officer has not taken it.
		expect(await read(officer)).toEqual([
			"not taken",
			"Kills 0/10",
			"Wins 0/4",
		]);

		await GuildContractWeekModel.updateOne(
			{ guildId: guild.id },
			{ $set: { weekStart: new Date(pickedAt - WEEK_MS) } }
		);
		expect(await read(member, "contracts/last-week")).toEqual([]);
	});

	test("a week closed late counts runs as they were at its end (#4069)", async () => {
		const { guild, member, officer, owner } = await crew();
		const contract = await ContractModel.create({
			enabled: true,
			name: "Over the weekend",
		});
		const id = String(contract._id);
		const task = { contractId: id, description: "Kills", goal: 10 };
		await ContractTaskModel.create(task);
		const start = weekStart(Date.now()) - WEEK_MS;
		const end = start + WEEK_MS;
		await GuildMemberModel.updateMany(
			{ guildId: guild.id },
			{ $set: { joinedAt: new Date(start - WEEK_MS) } }
		);
		await pickGuildContract(officer, guild.tag, id, start);
		const runOf = async (user: TestUser, fields: object) => {
			const run = await ContractRunModel.create({
				acceptedAt: new Date(start),
				contractId: id,
				steamId: user.steamId,
				userId: user.id,
				...fields,
			});
			await ContractTaskModel.create({ ...task, progress: 5, runId: run._id });
		};
		// Finished in the new week: 30 points when the old one ended.
		await runOf(member, {
			completedAt: new Date(end + 3_600_000),
			status: "complete",
			weekMark: { points: 30, weekStart: new Date(end) },
		});
		// Dropped in the new week, half done.
		await runOf(owner, { status: "abandoned" });
		const week = await weekRow(oid(guild.id), start);
		if (!week) {
			throw new Error("the pick made no week");
		}
		const raw = (await pointsOf(week, end)).get(id);
		expect(raw?.get(member.id)).toBe(30);
		expect(raw?.get(owner.id)).toBe(50);
	});

	test("a new member's run counts by when it was finished, not taken (#5445)", async () => {
		const { guild, member, officer, owner } = await crew();
		const contract = await ContractModel.create({
			enabled: true,
			name: "First day",
		});
		const id = String(contract._id);
		const task = { contractId: id, description: "Kills", goal: 10 };
		await ContractTaskModel.create(task);
		const hour = 3_600_000;
		const start = weekStart(Date.now()) - WEEK_MS;
		await GuildMemberModel.updateMany(
			{ guildId: guild.id },
			{ $set: { joinedAt: new Date(start + hour) } }
		);
		await pickGuildContract(officer, guild.tag, id, start);
		const over = start + 25 * hour;
		const runOf = async (user: TestUser, fields: object) => {
			const run = await ContractRunModel.create({
				acceptedAt: new Date(over - 4 * hour),
				contractId: id,
				steamId: user.steamId,
				userId: user.id,
				...fields,
			});
			await ContractTaskModel.create({ ...task, progress: 5, runId: run._id });
		};
		const done = (at: number) => ({
			completedAt: new Date(at),
			status: "rewarded",
		});
		await runOf(member, done(over + 4 * hour));
		await runOf(officer, done(over - 1));
		await runOf(owner, { status: "active" });
		const week = await weekRow(oid(guild.id), start);
		if (!week) {
			throw new Error("the pick made no week");
		}
		const later = (await pointsOf(week, over + 5 * hour)).get(id);
		expect(later?.get(member.id)).toBe(100);
		expect(later?.has(officer.id)).toBe(false);
		expect(later?.get(owner.id)).toBe(50);
		// During the wait nothing counts yet, also not a run that is still open.
		expect((await pointsOf(week, over - hour)).size).toBe(0);
	});

	test("shared reads give the same answer as separate ones (#1459)", async () => {
		const { guild, member, officer } = await crew();
		const contract = await ContractModel.create({
			enabled: true,
			name: "One task",
		});
		const id = String(contract._id);
		const task = { contractId: id, description: "Kills", goal: 10 };
		await ContractTaskModel.create(task);
		const now = Date.now();
		const pickedAt = weekStart(now);
		// Past the wait of a new member, so the run counts.
		await GuildMemberModel.updateMany(
			{ guildId: guild.id },
			{ $set: { joinedAt: new Date(pickedAt - WEEK_MS) } }
		);
		await pickGuildContract(officer, guild.tag, id, pickedAt);
		const run = await ContractRunModel.create({
			acceptedAt: new Date(pickedAt),
			contractId: id,
			status: "active",
			steamId: member.steamId,
			userId: member.id,
		});
		await ContractTaskModel.create({ ...task, progress: 5, runId: run._id });

		const contracts = spyOn(ContractModel, "find");
		const members = spyOn(GuildMemberModel, "find");
		const tasks = spyOn(ContractTaskModel, "find");
		const shared = await guildContractWeek(guild.tag, member, now);
		const rosters = members.mock.calls.filter((args) =>
			JSON.stringify(args).includes('"guildId":"')
		);
		// Tasks: the contract's own, those of the counted runs, the viewer's.
		const reads = [
			contracts.mock.calls.length,
			rosters.length,
			tasks.mock.calls.length,
		];
		for (const spy of [contracts, members, tasks]) {
			spy.mockRestore();
		}
		expect(reads).toEqual([1, 1, 3]);

		const week = await weekRow(oid(guild.id), pickedAt);
		if (!week) {
			throw new Error("the pick made no week");
		}
		const raw = await pointsOf(week, now + 1);
		const separate = await toDtos(week, barsFrom(week, raw), {
			nowMs: now,
			raw,
			roster: await rosterOf(week.guildId),
			viewerId: member.id,
		});
		expect(separate[0]?.mine?.raw).toBeGreaterThan(0);
		expect(separate[0]?.members).toHaveLength(3);
		expect(JSON.stringify(shared.contracts)).toBe(
			JSON.stringify(
				separate.map((dto, i) => ({ ...dto, run: shared.contracts[i]?.run }))
			)
		);
		expect(seen(shared.contracts[0]?.run)).toEqual(["active", "Kills 5/10"]);
	});
});
