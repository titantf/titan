/// <reference types="bun" />
// The boss fight stage of the hunt: the front legend (awake the longest) with
// the shared bar and the damage table; the next one before any wakes; nothing
// once all are done. Every name here is made up.
import { describe, expect, test } from "bun:test";
import { LEGEND_DAMAGE_RULES, type Legend } from "@hype/contracts/legends-hunt";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import {
	damageValueText,
	fightHealthPercent,
	LegendsFight,
} from "./legends-fight";

const legend = (slot: number, patch: Partial<Legend> = {}): Legend => ({
	art: null,
	beatenAt: null,
	className: "heavy",
	finalBlow: null,
	health: 2_000_000,
	maxHealth: 2_000_000,
	name: `Legend ${slot}`,
	numeral: "I",
	power: "",
	slot,
	status: "asleep",
	team: "red",
	top: [],
	wakesAt: "2026-12-20T12:00:00.000Z",
	weapons: [],
	...patch,
});

const render = (legends: Legend[]) =>
	renderWithSwitches(<LegendsFight legends={legends} />, allSwitches(true));

describe("LegendsFight", () => {
	test("puts the awake legend with the lowest slot on the stage", () => {
		const html = render([
			legend(1, { status: "beaten" }),
			legend(3, { name: "Later One", status: "awake" }),
			legend(2, {
				health: 1_240_000,
				name: "Front One",
				status: "awake",
				top: [{ damage: 9000, name: "Player A", rank: 1, steamId: "765611" }],
			}),
		]);
		expect(html).toContain("Front One");
		expect(html).not.toContain("Later One");
		expect(html).toContain("Boss fight");
		expect(html).toContain("62%");
		expect(html).toContain("1,240,000 of 2,000,000");
		expect(html).toContain("Player A");
		expect(html).toContain("Fight now");
	});

	test("lists every damage line and doubles the weak point", () => {
		const html = render([legend(1, { status: "awake" })]);
		for (const rule of LEGEND_DAMAGE_RULES) {
			expect(html).toContain(rule.label);
		}
		expect(html).toContain("Weak point");
		expect(html).toContain("Headshots");
		expect(html).toContain("heals 2%");
	});

	test("an engineer's weak point lights its table line", () => {
		const html = render([
			legend(1, { className: "engineer", status: "awake" }),
		]);
		expect(html).toContain("data-weak");
		expect(html).toContain("Weak point x2");
		// Destroy a building is +50; doubled on the weak point.
		const weakLine = html.split("data-weak")[1]?.split("</li>")[0] ?? "";
		expect(weakLine).toContain("+100");
	});

	test("no weak point while the class is not known", () => {
		const html = render([legend(1, { className: null, status: "awake" })]);
		expect(html).toContain("Class not known yet");
		expect(html).not.toContain("Weak point");
	});

	test("before any wakes, the next one waits without a bar", () => {
		const html = render([legend(2), legend(1, { name: "First Up" })]);
		expect(html).toContain("Up next");
		expect(html).toContain("First Up");
		expect(html).toContain("Wakes");
		expect(html).not.toContain('role="progressbar"');
		expect(html).not.toContain("Fight now");
	});

	test("nothing once every legend is beaten or got away", () => {
		const html = render([
			legend(1, { status: "beaten" }),
			legend(2, { status: "escaped" }),
		]);
		expect(html).not.toContain("rotl-fight");
	});
});

describe("helpers", () => {
	test("health percent to one decimal, clamped", () => {
		expect(fightHealthPercent(1_240_000, 2_000_000)).toBe(62);
		expect(fightHealthPercent(1, 3)).toBe(33.3);
		expect(fightHealthPercent(-5, 100)).toBe(0);
		expect(fightHealthPercent(500, 100)).toBe(100);
		expect(fightHealthPercent(5, 0)).toBe(0);
	});

	test("value text for counts and amounts", () => {
		const byCode = (code: string) => {
			const rule = LEGEND_DAMAGE_RULES.find((r) => r.code === code);
			if (!rule) {
				throw new Error(code);
			}
			return damageValueText(rule);
		};
		expect(byCode("kill")).toBe("+25");
		expect(byCode("finish_contract")).toBe("+1,000");
		expect(byCode("heal")).toBe("1 per 20 health healed");
		const kill = LEGEND_DAMAGE_RULES.find((r) => r.code === "kill");
		expect(kill && damageValueText(kill, 2)).toBe("+50");
	});
});
