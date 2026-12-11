import { describe, expect, test } from "bun:test";

import { hasHudBase, NO_BASE_REASON, testBase } from "../../test/base";
import { findEvent, parseAnimations, writeAnimations } from "./script";

const SAMPLE = `// comment
event HudHealthBonusPulse
{
	Animate	PlayerStatusHealthBonusImage 	Alpha		"255"		Linear 0.0 0.2
	RunEvent HudHealthBonusPulseLoop	0.4 // trailing
	FireCommand 3.2 "soundentry plng_contract"
}

event WeaponUsesClips	[$WIN32]
{
	Animate	AmmoInReserve	Position	"r50 r40"	Deaccel	0.0	0.4	[$WIN32]
}

event WeaponUsesClips	[$X360]
{
	Animate	AmmoInReserve	Position	"r60 r50"	Deaccel	0.0	0.4
}
`;

describe("parseAnimations", () => {
	const events = parseAnimations(SAMPLE);

	test("reads events, one command per line, with quoted arguments", () => {
		expect(events.map((event) => event.name)).toEqual([
			"HudHealthBonusPulse",
			"WeaponUsesClips",
			"WeaponUsesClips",
		]);
		expect(events[0]?.commands.map((command) => command.args)).toEqual([
			[
				"Animate",
				"PlayerStatusHealthBonusImage",
				"Alpha",
				"255",
				"Linear",
				"0.0",
				"0.2",
			],
			["RunEvent", "HudHealthBonusPulseLoop", "0.4"],
			["FireCommand", "3.2", "soundentry plng_contract"],
		]);
	});

	test("keeps conditions on events and commands", () => {
		expect(events[1]?.condition).toBe("$WIN32");
		expect(events[1]?.commands[0]?.condition).toBe("$WIN32");
	});

	test("finds the definition the platform uses", () => {
		const found = findEvent([events], "weaponusesclips");
		expect(found?.commands[0]?.args[3]).toBe("r50 r40");
		expect(findEvent([events], "Missing")).toBeUndefined();
	});

	test("round trips through the writer", () => {
		expect(parseAnimations(writeAnimations(events))).toEqual(events);
	});

	test("rejects text that is not an event list", () => {
		expect(() => parseAnimations('"hudanimations_manifest" { }')).toThrow();
		expect(() => parseAnimations("event Open {")).toThrow();
	});
});

describe.skipIf(!hasHudBase)(
	`TF2's animation files (${NO_BASE_REASON})`,
	() => {
		const base = hasHudBase ? testBase() : undefined;
		const files = (base?.paths() ?? []).filter(
			(path) =>
				path.startsWith("scripts/hudanimations") &&
				path !== "scripts/hudanimations_manifest.txt"
		);

		test("every default animation file parses and round trips", () => {
			expect(files.length).toBeGreaterThan(1);
			for (const file of files) {
				const events = parseAnimations(base?.read(file) ?? "");
				expect(events.length).toBeGreaterThan(0);
				expect(parseAnimations(writeAnimations(events))).toEqual(events);
			}
		});
	}
);
