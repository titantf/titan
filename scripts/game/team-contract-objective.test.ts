// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// Team contracts: which one listens to what. Source pins: there is no
// SourcePawn VM in CI.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-missions"
);
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

test("the revived Medic's death is remembered, as the Civilian's is (#4304)", () => {
	expect(read("sidequest-lifecycle.sp")).toMatch(
		/if \([^)]*SQ_KIND_ESCORT[^)]*SQ_KIND_PROTECT[^)]*SQ_KIND_MEDIC\)\s*\{\s*SideQuestNpc_OnDeath\(/u
	);
	// The planned fall before the revive is not that death.
	expect(read("sidequest-medic.sp")).toMatch(
		/s_bSqMedicUp\[SQ_MEDIC_SLOT\] = true;\s*g_bSqNpcDown\[SQ_MEDIC_SLOT\] = false;/u
	);
});

test("Hold on! is only for what the team protects (#4305)", () => {
	const bar = read("sidequest-bossbar.sp");
	expect(bar).toMatch(
		/if \(SideQuestBar_Guards\(g_iSqKind\)\)\s*\{\s*SideQuestBar_Warn\(/u
	);
	const guards = /bool SideQuestBar_Guards\(int kind\)\n\{[\s\S]*?^\}/mu.exec(
		bar
	);
	const left = [...(guards?.[0] ?? "").matchAll(/kind != SQ_KIND_(\w+)/gu)];
	expect(left.map((m) => m[1]).sort()).toEqual([
		"BUSTER",
		"CAPTURE",
		"GIANT",
		"SNIPER",
		"TANK",
	]);
});
