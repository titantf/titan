// The Titan+ trail (!ctrail, titan-plus/trail.sp) and Low Performance Mode
// (#1646): the setting says that it hides trails, so it hides this one like the
// item trails, on a disguised Spy too. It also ends with Titan+, not at the next
// death (#4889; the rule: tests/test-titan-plus.sp). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** The body of a SourcePawn function, from its signature to the closing brace. */
const body = (source: string, signature: string): string => {
	const start = source.indexOf(`\n${signature}\n{`);
	if (start === -1) {
		throw new Error(`${signature} not found`);
	}
	return source.slice(start, source.indexOf("\n}", start));
};

const EFFECTS = read("titan-plus/effects.sp");
const TRAIL = read("titan-plus/trail.sp");
const DISGUISE = read("titan-plus/disguise.sp");

describe("the Titan+ trail in Low Performance Mode", () => {
	test("the choice is read with the other settings", () => {
		expect(read("titan-plus.sp")).toContain("#include <titan/lowperf>");
		expect(body(EFFECTS, "void Effects_LoadSettings(int client)")).toContain(
			"g_bLowPerformance[client] = Titan_ChoseLowPerformance(client);"
		);
	});

	test("the trail asks who gets it", () => {
		const equip = body(TRAIL, "bool Trail_Equip(int client)");
		expect(equip).toContain("Effects_SetFlags(entity);");
		expect(equip).toContain(
			"SDKHook(entity, SDKHook_SetTransmit, Hook_CustomTrailTransmit);"
		);
		const hook = body(
			EFFECTS,
			"public Action Hook_CustomTrailTransmit(int entity, int viewer)"
		);
		expect(hook).toContain("Effects_SetFlags(entity);");
		expect(hook).toContain(
			"g_bLowPerformance[viewer] ? Plugin_Handled : Plugin_Continue"
		);
	});

	test("the copy on a disguised Spy follows the same rule", () => {
		expect(
			body(
				DISGUISE,
				"public Action Hook_DisguiseTransmit(int entity, int viewer)"
			)
		).toContain(
			"(trail ? g_bLowPerformance[viewer] : g_bHideEffects[viewer]) ? Plugin_Handled : Plugin_Continue"
		);
	});
});

describe("the Titan+ trail when the account changes", () => {
	test("each load of the account checks the trail", () => {
		const load = body(
			read("titan-plus/globals.sp"),
			"void Plus_Load(int client)"
		);
		expect(load.indexOf("Trail_CheckStatus(client);")).toBeGreaterThan(
			load.indexOf("g_Plus[client].trailType = ")
		);
	});

	test("without Titan+ no trail is wanted, and a wrong one goes", () => {
		const check = body(TRAIL, "void Trail_CheckStatus(int client)");
		expect(check).toContain(
			"int wanted = g_Plus[client].plus ? g_Plus[client].trailType : 0;"
		);
		expect(check).toContain("Trail_Remove(client);");
	});
});
