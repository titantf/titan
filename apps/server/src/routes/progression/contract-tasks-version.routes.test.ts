// Two people with the tasks of the same contract open: the second save is
// refused, one after the other and both at once (#4264).
import { describe, expect, test } from "bun:test";
import { ContractModel, ContractTaskModel, LawModuleModel } from "@hype/db";

import {
	codeOf,
	makeUser,
	send,
	setupProgressionRoutes,
} from "./progression-routes.fixtures";

setupProgressionRoutes();

interface Templates {
	tasks: { description: string }[];
	tasksVersion: string;
}

async function contractWithTasks(code: string) {
	const admin = await makeUser();
	const module = await LawModuleModel.create({ code });
	const contract = await ContractModel.create({ name: code });
	const path = `/admin/contracts/${String(contract._id)}`;
	const save = (description: string, version?: string) =>
		send(
			"PUT",
			`${path}/tasks`,
			admin,
			{
				tasks: [{ description, goal: 5, lawModuleId: String(module._id) }],
				version,
			},
			{ role: "admin" }
		);
	const read = async () =>
		(await (
			await send("GET", `${path}/templates`, admin, null, { role: "admin" })
		).json()) as Templates;
	return { contractId: contract._id, read, save };
}

describe("saving contract tasks that changed (#4264)", () => {
	test("the tasks the form was opened with must still be the saved ones", async () => {
		const { read, save } = await contractWithTasks("tasks_version");
		const opened = await read();
		expect((await save("First", opened.tasksVersion)).status).toBe(200);

		const late = await save("Second", opened.tasksVersion);
		expect(late.status).toBe(409);
		expect(await codeOf(late)).toBe("TASKS_CHANGED");
		const now = await read();
		expect(now.tasks.map((t) => t.description)).toEqual(["First"]);

		// With the new state loaded it saves; the same text is a new version too.
		const again = await save("First", now.tasksVersion);
		expect(again.status).toBe(200);
		const saved = (await again.json()) as Templates;
		expect(saved.tasksVersion).not.toBe(now.tasksVersion);
	});

	test("two saves at once: one counts", async () => {
		const { contractId, read, save } = await contractWithTasks("tasks_race");
		const { tasksVersion } = await read();
		const both = await Promise.all([
			save("One", tasksVersion),
			save("Two", tasksVersion),
		]);
		expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(await ContractTaskModel.countDocuments({ contractId })).toBe(1);
	});

	test("a page of before this check sends no version and saves", async () => {
		const { read, save } = await contractWithTasks("tasks_old_page");
		expect((await save("First")).status).toBe(200);
		expect((await save("Second")).status).toBe(200);
		expect((await read()).tasks.map((t) => t.description)).toEqual(["Second"]);
	});
});
