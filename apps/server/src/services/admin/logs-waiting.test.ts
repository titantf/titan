// Follow ups that wait stay in both activity lists until somebody deals with
// them: their age and a busy week do not matter (#4263).
import { describe, expect, test } from "bun:test";
import { ServerLogModel, type ServerLogStatus } from "@hype/db";

import { makeUser, setupAdminDatabase } from "./admin.fixtures";
import { listMyActivity, listTeamActivity } from "./logs";

setupAdminDatabase();

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const messages = (rows: { message: string }[]) => rows.map((r) => r.message);

describe("waiting follow ups (#4263)", () => {
	test("are listed however old, with the newest first", async () => {
		const mod = await makeUser("mod");
		const row = (message: string, status: ServerLogStatus, days: number) => ({
			actorId: mod.id,
			createdAt: daysAgo(days),
			message,
			status,
		});
		await ServerLogModel.create([
			row("sent in", "submitted", 9),
			row("asked for", "required", 40),
			row("sent back", "rejected", 20),
			row("not accepted", "not_accepted", 30),
			row("settled", "accepted", 9),
			row("x<[U:1:1]><> rated map 5", "submitted", 9),
			row("y<[U:1:1]><> rated map 6", "optional", 1),
		]);

		const team = await listTeamActivity();
		expect(messages(team.queue)).toEqual(["sent in", "asked for"]);
		expect(messages(team.past)).toEqual(["y<[U:1:1]><> rated map 6"]);
		const mine = await listMyActivity(mod.id);
		expect(messages(mine.actionRequired)).toEqual([
			"sent back",
			"not accepted",
			"asked for",
		]);
		expect(messages(mine.past)).toEqual(["y<[U:1:1]><> rated map 6"]);
	});

	test("are not pushed out by more than 500 newer actions", async () => {
		const mod = await makeUser("mod");
		const { insertedCount } = await ServerLogModel.collection.insertMany([
			...["submitted", "required"].map((status) => ({
				actorId: mod.id,
				createdAt: daysAgo(3),
				message: `busy ${status}`,
				status,
			})),
			...Array.from({ length: 520 }, (_, n) => ({
				actorId: mod.id,
				createdAt: new Date(Date.now() - n * 1000),
				message: `action ${n}`,
				status: "optional",
			})),
		]);
		expect(insertedCount).toBe(522);

		const team = await listTeamActivity();
		expect(messages(team.queue)).toContain("busy submitted");
		expect(messages(team.queue)).toContain("busy required");
		expect(team.past).toHaveLength(500);
		const mine = await listMyActivity(mod.id);
		expect(messages(mine.actionRequired)).toEqual(["busy required"]);
		expect(mine.past).toHaveLength(500);
	});

	test("old text is read without its slashes before quotes (#5299)", async () => {
		const mod = await makeUser("mod");
		await ServerLogModel.create({
			actorId: mod.id,
			explanation: "He didn\\'t stop",
			message: 'said \\"no\\" in C:\\new',
			status: "required",
		});
		expect((await listMyActivity(mod.id)).actionRequired[0]).toMatchObject({
			explanation: "He didn't stop",
			message: 'said "no" in C:\\new',
		});
	});
});
