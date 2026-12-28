/// <reference types="bun" />

// A contract that was being written when the page closed (#4402).
import { describe, expect, test } from "bun:test";

import { type Draft, EMPTY_DRAFT, keptDraft, newTask } from "./draft";

const OFFERED = {
	gamemodes: ["payload"],
	maps: ["pl_upward"],
	modules: [
		{
			class: "count" as const,
			code: "kill",
			description: "",
			gamemodes: ["payload"],
			label: "Kills",
		},
	],
	servers: [{ id: "one", name: "Server one" }],
};

describe("keptDraft", () => {
	test("shows what was written as it was", () => {
		const written: Draft = {
			...EMPTY_DRAFT,
			description: "Any class is fine.",
			name: "Hot Streak",
			tasks: [
				{ ...newTask("kill"), goal: "", maps: ["pl_upward"] },
				{ ...newTask("kill"), after: true, servers: ["one"] },
			],
		};
		expect(keptDraft(written, OFFERED)).toEqual(written);
	});

	test("leaves out what is no longer offered", () => {
		const { tasks } = keptDraft(
			{
				...EMPTY_DRAFT,
				tasks: [
					newTask("assist"),
					{
						...newTask("kill"),
						after: true,
						maps: ["pl_upward", "pl_gone"],
						servers: ["gone"],
					},
				],
			},
			OFFERED
		);
		expect(tasks).toHaveLength(1);
		expect(tasks[0]).toMatchObject({
			after: false,
			code: "kill",
			maps: ["pl_upward"],
			servers: [],
		});
	});
});
