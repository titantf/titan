import { describe, expect, test } from "bun:test";

import { chatCommands, siteCommands } from "./commands-site";
import { allCommands } from "./docs-gen";
import { usage } from "./docs-gen-tables";
import { liveOnlyCommands, parseLiveCommands } from "./live-commands";

const HEAD = [
	"| Command | Type | Flag | Description | Source |",
	"| --- | --- | --- | --- | --- |",
];

describe("commands of the live servers on the commands page", () => {
	test("rows with the same text are one command, a row with none is left out", () => {
		const commands = parseLiveCommands(
			[
				"## Rock The Vote",
				"",
				...HEAD,
				"| `sm_rtv` | player |  | Vote for another map | umc |",
				"| `sm_rockthevote` | player |  | Vote for another map | umc |",
				"| `sm_silent` | player |  |  | umc |",
			].join("\n")
		);
		expect(commands.map((c) => c.names)).toEqual([
			["sm_rtv", "sm_rockthevote"],
		]);
		expect(commands[0]?.admin).toBeNull();
	});

	// "!em" is the command em (the emote menu), never sm_em (the backpack).
	test("a chat name another command answers is not listed", () => {
		const listed = chatCommands(allCommands()).filter((c) => c.admin === null);
		expect(listed.filter((c) => c.names.length === 0)).toEqual([]);
		const owner = (name: string) => listed.find((c) => c.names.includes(name));
		expect(owner("em")?.plugin).toBe("titan-effects");
		expect(owner("sm_em")).toBeUndefined();
		expect(owner("sm_emote")).toBeUndefined();
		expect(owner("sm_emotes")?.plugin).toBe("titan-items");
		// One command with both names keeps both.
		expect(owner("sm_tp")).toBe(owner("tp"));
	});

	// The guides and !help tell players to type these, so the page must know
	// them. Slender Fortress and the map vote are not titan plugins.
	test("has the map vote and the Slender Fortress commands", () => {
		const names = new Set(
			liveOnlyCommands(new Set())
				.filter((c) => c.admin === null)
				.flatMap((c) => c.names)
		);
		const missing = [
			"sm_rtv",
			"sm_nominate",
			"sm_slender",
			"sm_slhelp",
			"sm_slghost",
			"sm_slpack",
			"sm_slnextpack",
			"sm_slafk",
			"sm_flashlight",
		].filter((name) => !names.has(name));
		expect(missing).toEqual([]);
	});

	// Players type these on our servers, and only staff can spawn a vehicle.
	test("has the pets, votes, trade chat, Idle server and Bowling commands", () => {
		const listed = liveOnlyCommands(new Set());
		const player = new Set(
			listed.filter((c) => c.admin === null).flatMap((c) => c.names)
		);
		const missing = [
			"sm_pets",
			"sm_petname",
			"sm_pitch",
			"sm_votekick",
			"sm_voteban",
			"sm_votemute",
			"sm_extend",
			"sm_votemenu",
			"sm_wave",
			"sm_voterestart",
			"sm_ready",
			"sm_tc",
			"sm_amp",
			"sm_freerun",
			"sm_farmshop",
			"sm_giveall",
			"sm_strangehud",
			"sm_vehmenu",
			"sm_bowl",
			"sm_leave",
			"sm_btop",
			"sm_bscore",
			"sm_bhelp",
		].filter((name) => !player.has(name));
		expect(missing).toEqual([]);
		const staff = listed.find((c) => c.names.includes("sm_veh"));
		expect(staff?.admin).toBe("b");
	});

	// Titan+ members have the flag of these, so they are not "Staff only".
	test("Titan+ perks are listed for Titan+ members", () => {
		const rows = siteCommands(
			[...allCommands(), ...liveOnlyCommands(new Set())],
			usage
		);
		const plus = (start: string) =>
			rows.find((r) => r.command.split(" ")[0] === start);
		for (const name of ["!resizeme", "!resetme", "!fakeitem"]) {
			expect(plus(name)?.category).toBe("Titan+");
			expect(plus(name)?.description).toEndWith("Titan+ only.");
		}
		expect(plus("sm_resizeme")).toBeUndefined();
		expect(plus("sm_resize")?.category).toBe("Staff");
	});
});
