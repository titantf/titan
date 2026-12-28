import { describe, expect, test } from "bun:test";
import type { TemplateServer } from "@hype/contracts/staff-server-templates";

import {
	assignmentFor,
	templateChanges,
	templateContentLine,
} from "./template-assign";

const on = (id: string, templateId: string | null) =>
	({ id, templateId }) as TemplateServer;

describe("assignmentFor", () => {
	const list = {
		servers: [on("s1", "a"), on("s2", "b"), on("s3", "b"), on("s4", null)],
	};

	test("keeps the other servers of the template", () => {
		expect(assignmentFor(list, "s1", "b")).toEqual({
			serverIds: ["s2", "s3", "s1"],
			templateId: "b",
			was: ["s2", "s3"],
		});
		expect(assignmentFor(list, "s4", "a")).toEqual({
			serverIds: ["s1", "s4"],
			templateId: "a",
			was: ["s1"],
		});
	});

	test("no template takes only this server off the one it is on", () => {
		expect(assignmentFor(list, "s2", null)).toEqual({
			serverIds: ["s3"],
			templateId: "b",
			was: ["s2", "s3"],
		});
	});

	test("nothing to save when it is there already or gone", () => {
		expect(assignmentFor(list, "s1", "a")).toBeNull();
		expect(assignmentFor(list, "s4", null)).toBeNull();
		expect(assignmentFor(list, "s9", "a")).toBeNull();
	});
});

describe("templateChanges", () => {
	const list = {
		packs: [
			{ id: "mvm", matches: [], name: "MvM" },
			{ id: "vsh", matches: [], name: "VSH" },
		],
		pools: [{ id: "p1", name: "Classic maps" }],
	};
	const from = {
		id: "a",
		packIds: ["mvm"],
		plugins: [
			{ name: "Titan-MvM", on: true },
			{ name: "votes", on: true },
			{ name: "old", on: true },
		],
		poolId: null,
		settings: [
			{ name: "mp_timelimit", value: "30" },
			{ name: "sv_gravity", value: "800" },
		],
	};
	const to = {
		id: "b",
		packIds: ["vsh"],
		plugins: [
			{ name: "titan-mvm", on: true },
			{ name: "votes", on: false },
			{ name: "vsh", on: true },
		],
		poolId: "p1",
		settings: [{ name: "mp_timelimit", value: "45" }],
	};
	const missionPools = [
		{ id: "m1", name: "Hard ones", serverIds: ["s2"], templateIds: ["b"] },
	];

	test("names everything that differs and nothing else", () => {
		expect(
			templateChanges({ from, list, missionPools, serverId: "s1", to })
		).toEqual([
			{ label: "Map pool", text: "Classic maps" },
			{ label: "Game modes", text: "Added: VSH. Removed: MvM." },
			{
				label: "Plugins",
				text: "On: vsh. Off: votes. No longer set by a template: old.",
			},
			{
				label: "Settings",
				text: "Set: mp_timelimit 45. No longer set by a template: sv_gravity.",
			},
			{ label: "Mission pool", text: "Hard ones" },
		]);
	});

	test("a mission pool of the server itself stays", () => {
		const labels = templateChanges({
			from,
			list,
			missionPools,
			serverId: "s2",
			to,
		}).map((change) => change.label);
		expect(labels).not.toContain("Mission pool");
	});

	test("the same content is no change, taking it off is", () => {
		expect(
			templateChanges({
				from,
				list,
				missionPools: [],
				serverId: "s1",
				to: { ...from, id: "c" },
			})
		).toEqual([]);
		expect(
			templateChanges({
				from: to,
				list,
				missionPools,
				serverId: "s1",
				to: null,
			}).map((change) => change.text)
		).toEqual([
			"None: the server keeps its own map rotation",
			"Removed: VSH.",
			"No longer set by a template: titan-mvm, votes, vsh.",
			"No longer set by a template: mp_timelimit.",
			"The one for all servers",
		]);
	});
});

test("templateContentLine says what a template holds", () => {
	const template = {
		description: "",
		id: "a",
		name: "A",
		packIds: ["mvm", "gone"],
		pluginCount: 1,
		poolId: "p1",
		revision: 1,
		serverIds: [],
		settingCount: 2,
		sponsorPick: false,
		updatedAt: null,
	};
	expect(
		templateContentLine(template, {
			packs: [{ id: "mvm", matches: [], name: "MvM" }],
			pools: [{ id: "p1", name: "Classic" }],
		})
	).toBe("Pool: Classic · Game modes: MvM · 1 plugin · 2 settings");
});
