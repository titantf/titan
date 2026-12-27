/**
 * One owner per name, over the titan plugins, the Hub plugins beside them and
 * the live snapshot. `!ex` once opened the gem exchange and voted for more map
 * time: the checker did not read the Hub plugins.
 */
import { describe, expect, test } from "bun:test";

import { collisions, report } from "./collisions";
import { hubFileRegs, hubPlugins, hubRegs, liveRegs } from "./hub-regs";
import type { Reg } from "./smx-regs";

const namesOf = (regs: { name: string }[]) => regs.map((r) => r.name);

describe("plugin name collisions", () => {
	test("no name has two owners outside collisions.allow.json", () => {
		expect(namesOf(report().collisions)).toEqual([]);
	});

	test("the Hub plugins of setup.sh are read, with Ultimate Mapchooser", () => {
		expect(hubPlugins()).toContain("extendmap");
		const names = namesOf(hubRegs());
		for (const name of ["sm_extend", "sm_poser", "sm_cv", "sm_nominate"]) {
			expect(names).toContain(name);
		}
	});

	test("a Hub plugin with a titan command is a collision", () => {
		const line = 'RegConsoleCmd("sm_ex", Command_Vote, "Vote");';
		const hub = hubFileRegs("made-up", "made-up.sp", line);
		const titan: Reg = {
			detail: "RegConsoleCmd → Command_Exchange",
			kind: "command",
			name: "sm_ex",
			plugin: "titan-players",
			where: "titan-players/help.sp:30",
		};
		expect(namesOf(collisions([...hub, titan]))).toEqual(["sm_ex"]);
	});

	test("a command registered only when it is free is none", () => {
		const guard = 'if (!CommandExists("sm_ex"))\n{\n\t';
		const line = 'RegConsoleCmd("sm_ex", Command_Vote, "Vote");';
		expect(hubFileRegs("made-up", "made-up.sp", guard + line)).toEqual([]);
	});

	test("the live snapshot counts only where a titan plugin has the name", () => {
		expect(namesOf(liveRegs(new Set(["sm_help"])))).toEqual(["sm_help"]);
	});
});
