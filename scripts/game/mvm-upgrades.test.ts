// MvM auto-upgrade on the website (titantf/titan#1327): the class plans, the
// upgrade names and the text form of a player's own order are the plugin's.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MVM_UPGRADE_NAMES } from "../../packages/contracts/src/mvm-upgrade-names";
import {
	groupFirst,
	MVM_CLASSES,
	MVM_UPGRADE_PICKS,
	type MvmUpgradeOrder,
	readUpgradeOrder,
	togglePick,
	upgradeId,
	upgradesOf,
	writeUpgradeOrder,
} from "../../packages/contracts/src/mvm-upgrade-order";
import { MVM_UPGRADE_PLANS } from "../../packages/contracts/src/mvm-upgrade-plans";
import { PLAYER_SETTINGS } from "../../packages/contracts/src/player-settings";

const MODULES = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-mvm"
);
const read = (file: string) => readFileSync(join(MODULES, file), "utf8");

/** The rows between the braces of `static|stock const char <name>[][]`. */
const table = (file: string, name: string): string => {
	const text = read(file);
	const start = text.indexOf("{", text.indexOf(`${name}[][]`));
	return text.slice(start, text.indexOf("};", start));
};
const STEP = /^\t"(\w+) (?:extra )?(\w+ [^"]+)",?$/gm;
const NAME = /^\t"([^"]+)", "([^"]+)",?$/gm;

const EMPTY: MvmUpgradeOrder = { groups: [], picks: [] };

describe("MvM upgrade order", () => {
	test("the plans and the names are the plugin's", () => {
		const steps = [
			...table("autoupgrade-plans.sp", "s_AutoDefaultPlans").matchAll(STEP),
		];
		expect(steps.length).toBeGreaterThan(300);
		for (const { id, label } of MVM_CLASSES) {
			const plan = steps
				.filter(([, name]) => name === label.toLowerCase())
				.map(([, , step]) => step);
			expect([label, MVM_UPGRADE_PLANS[id]] as unknown).toEqual([label, plan]);
		}
		const names = [
			...table("autoupgrade-names.sp", "s_AutoNames").matchAll(NAME),
		].map(([, attribute, name]) => [attribute, name]);
		expect(MVM_UPGRADE_NAMES as unknown).toEqual(names);
	});

	// Players could not get rid of it once it was bought (titantf/titan#1586).
	test("auto-upgrade never buys jump height", () => {
		const jump = "increased jump height";
		for (const { id, label } of MVM_CLASSES) {
			const steps = MVM_UPGRADE_PLANS[id].filter((s) => s.includes(jump));
			expect([label, steps] as unknown).toEqual([label, []]);
		}
		const rest = read("autoupgrade-rest.sp");
		expect(rest).toContain(`#define AUTO_LEFT_OUT "${jump}"`);
		expect(rest).toContain("StrEqual(entry.attr, AUTO_LEFT_OUT, false)");
	});

	test("no two upgrades of a class have the same id or label", () => {
		for (const { id, label } of MVM_CLASSES) {
			const upgrades = upgradesOf(id);
			expect([label, new Set(upgrades.map((u) => u.id)).size]).toEqual([
				label,
				upgrades.length,
			]);
			expect([
				label,
				new Set(upgrades.map((u) => u.group + u.label)).size,
			]).toEqual([label, upgrades.length]);
		}
	});

	// tests/test-titan-mvm-autoupgrade.sp has the same ids and texts.
	test("ids and texts are the plugin's", () => {
		expect(upgradeId("player health regen")).toBe("3751");
		expect(upgradeId("Primary Damage Bonus")).toBe("dd67");
		expect(upgradeId("canteen critboost")).toBe("05da");
		const text = "1C,6BWC3751dd673751,7zz";
		expect(readUpgradeOrder(text, 6)).toEqual({
			groups: ["B", "W", "C"],
			picks: ["3751", "dd67"],
		});
		for (const classId of [1, 3, 7]) {
			expect(readUpgradeOrder(text, classId)).toEqual(EMPTY);
		}
		const added = writeUpgradeOrder("1BWC,6WBC3751", 3, {
			groups: [],
			picks: ["05da"],
		});
		expect(added).toBe("1BWC,305da,6WBC3751");
		expect(writeUpgradeOrder(added, 1, EMPTY)).toBe("305da,6WBC3751");
	});

	test("picks and groups change as in the menu", () => {
		let order = EMPTY;
		for (let at = 0; at <= MVM_UPGRADE_PICKS; at += 1) {
			order = togglePick(order, `000${at.toString(16)}`);
		}
		expect(order.picks).toHaveLength(MVM_UPGRADE_PICKS);
		expect(order.picks).not.toContain("000a");
		expect(togglePick(order, "0003").picks[3]).toBe("0004");
		const body = groupFirst(order, "B");
		expect(body.groups).toEqual(["B", "W", "C"]);
		expect(groupFirst(body, "C").groups).toEqual(["C", "B", "W"]);
	});

	test("an order of every class fits the setting", () => {
		let text = "";
		for (const { id } of MVM_CLASSES) {
			const picks = upgradesOf(id)
				.slice(0, MVM_UPGRADE_PICKS)
				.map((upgrade) => upgrade.id);
			text = writeUpgradeOrder(text, id, { groups: ["C", "B", "W"], picks });
		}
		const setting = PLAYER_SETTINGS.find(
			({ key }) => key === "mvmUpgradeOrder"
		);
		expect(setting?.type === "text" && setting.maxLength).toBe(480);
		expect(text.length).toBeLessThanOrEqual(480);
	});
});
