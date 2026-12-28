// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// Small faults that a player meets in chat: who may ask for a hint, a vote that
// nobody answers, and shots that count again on a new map. Source pins: there is
// no SourcePawn VM in CI.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

test("only a player on the team moves the hint on (#4306)", () => {
	const ask = read("titan-mvm/guide-ask.sp");
	const command =
		/Action Command_GuideHint\([^)]*\)\n\{[\s\S]*?^\}/mu.exec(ask)?.[0] ?? "";
	const check = command.search(/if \(!Guide_Plays\(client\)\)/u);
	expect(check).toBeGreaterThan(-1);
	expect(check).toBeLessThan(command.search(/s_fGuideAskOwn\[client\]/u));
});

test("a Fast mode vote that nobody answers says so (#4308)", () => {
	const fast = read("titan-mvm/fast.sp");
	expect(fast).toMatch(
		/new Menu\(Fast_OnMenu, MenuAction_VoteCancel \| MenuAction_VoteEnd/u
	);
	// The panel of NativeVotes, then the menu.
	expect(fast).toMatch(
		/action == MenuAction_VoteCancel\)\s*\{[^}]*Fast_Result\(false\);/u
	);
	expect(fast).toMatch(
		/VoteCancel \|\| action == MenuAction_VoteEnd\)\s*\{\s*Fast_Result\(action == MenuAction_VoteEnd && /u
	);
});

test("a shot on a new map wears the weapon from the first one (#4307)", () => {
	expect(read("titan-robotweapons/wear.sp")).toMatch(
		/if \(now < s_fLastUse\[client\] \|\| now - s_fLastUse\[client\] >= ROBOTHOLD_USE_GAP\)/u
	);
});
