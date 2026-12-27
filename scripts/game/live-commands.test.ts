import { describe, expect, test } from "bun:test";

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
});
