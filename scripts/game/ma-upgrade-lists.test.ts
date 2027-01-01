// Whose Machine Attacks list the station has (titantf/titan#1596): every list of
// the pack is a known one in titan-mvm/autoupgrade-lists.sp, and auto-upgrade
// asks before it buys. The rules themselves are tested in
// tests/test-titan-mvm-autoupgrade.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const LISTS = join(ROOT, "game", "custom", "mvm", "scripts", "ma_pu");
const SCRIPTING = join(ROOT, "game", "tf", "addons", "sourcemod", "scripting");
const QUOTED = /"([^"]*)"/g;

const source = (file: string) =>
	readFileSync(join(SCRIPTING, "titan-mvm", file), "utf8");

/** The strings of one `name[][] = { ... }` table. */
function table(text: string, name: string): string[] {
	const start = text.indexOf(`${name}[][] = {`);
	expect(start, name).toBeGreaterThan(-1);
	const body = text.slice(start, text.indexOf("}", start));
	return [...body.matchAll(QUOTED)].map((m) => m[1] ?? "");
}

describe("Machine Attacks upgrade lists and their buyers", () => {
	const rules = source("autoupgrade-lists.sp");

	test("every list of the pack is for one class or for everyone", () => {
		const known = new Set([
			...table(rules, "shared"),
			...table(rules, "g_AutoClassNames")
				.filter((name) => name !== "")
				.map((name) => `mvm_pu_${name}`),
		]);
		const files = readdirSync(LISTS).filter((file) => file.endsWith(".txt"));
		expect(files.length).toBeGreaterThan(9);
		expect(
			files.filter((file) => !known.has(file.slice(0, -".txt".length)))
		).toEqual([]);
	});

	test("the players get their list on BLU too, as on Attack on Teufort (#6408)", () => {
		const players = source("upgrade-lists-players.sp");
		const spawned = players.slice(players.indexOf("void UpLists_Spawned("));
		expect(spawned.slice(0, spawned.indexOf("return;"))).toContain(
			"GetClientTeam(client) != Mvm_HumanTeam()"
		);
		expect(players).not.toContain("TFTeam_Red");
	});

	test("nothing is bought from another class's list, plan or leftover", () => {
		const spend = source("autoupgrade-spend.sp");
		const held = spend.indexOf("s_bAutoHeld[client] = AutoLists_Holds(");
		expect(held).toBeGreaterThan(-1);
		expect(
			spend.indexOf("AutoUpgrade_BuyStep(client, class, s")
		).toBeGreaterThan(held);
		expect(spend.indexOf("AutoRest_Spend(client, class")).toBeGreaterThan(held);
	});

	test("a third disposable sentry is not asked or saved for (#5133)", () => {
		const spend = source("autoupgrade-spend.sp");
		const step = spend.slice(spend.indexOf("int AutoUpgrade_BuyStep("));
		const full = step.indexOf("Disposable_Full(client, entry.attr)");
		expect(full).toBeGreaterThan(-1);
		expect(step.indexOf("cash < cost")).toBeGreaterThan(full);
		expect(step.indexOf("AutoUpgrade_BuyOne(")).toBeGreaterThan(full);
	});

	test("an unknown list sells only the plan", () => {
		expect(source("autoupgrade-spend.sp")).toContain(
			"waiting == -1 && g_iAutoListFor != AUTO_LIST_UNKNOWN"
		);
	});
});
