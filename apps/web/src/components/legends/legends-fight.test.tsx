/// <reference types="bun" />
// The boss fight stage of the hunt: the target of the rotation's turn (#871)
// with the shared bar and the damage table; a defeated one leaves the stage;
// the next one before any wakes; nothing once all are done; its heals
// (#1002) as a green tick-up, the escort, the sabotage line and green news
// lines, and none of them on an older API. Every name here is made up.
import { describe, expect, test } from "bun:test";
import {
	LEGEND_DAMAGE_RULES,
	LEGEND_TIERS,
	type Legend,
	type LegendFight,
	type LegendHealEvent,
} from "@hype/contracts/legends-hunt";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import {
	damageValueText,
	fightHealthPercent,
	LegendsFight,
} from "./legends-fight";
import {
	fightFeed,
	healPreventedText,
	healTick,
	healTickText,
} from "./legends-fight-heal";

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

const ENDS = "2026-12-20T12:00:00.000Z";

const fight = (patch: Partial<LegendFight> = {}): LegendFight => ({
	escort: null,
	heals: [],
	orders: [
		{
			code: "robot",
			endsAt: ENDS,
			goal: 100,
			label: "Beat its robot 100 times",
			progress: 38,
			status: "open",
		},
		{
			code: "kill",
			endsAt: ENDS,
			goal: 10_000,
			label: "Get 10,000 kills",
			progress: 12_345,
			status: "filled",
		},
	],
	phase: "weakPoint",
	phaseLabel: "Weak point",
	phaseText: "Its weak point hurts it more.",
	sabotage: null,
	vote: {
		closesAt: ENDS,
		open: true,
		options: [
			{ id: "bounty", label: "Bounty", text: "Robot kills.", votes: 3 },
			{ id: "rally", label: "Rally", text: "Play counts more.", votes: 1 },
		],
		winner: null,
	},
	...patch,
});

/** 19 Dec 2026 runs I to VII: at 09:50 UTC it is III's turn. */
const NOW = new Date("2026-12-19T09:50:00.000Z");

const heal = (patch: Partial<LegendHealEvent> = {}): LegendHealEvent => ({
	amount: 2000,
	at: "2026-12-19T09:48:00.000Z",
	id: "h1",
	label: "Repair crew",
	legend: 1,
	source: "regen",
	text: "Heal One healed 2,000 HP: Repair crew",
	...patch,
});

const render = (legends: Legend[], now = NOW) =>
	renderWithSwitches(
		<LegendsFight legends={legends} now={now} />,
		allSwitches(true)
	);

describe("LegendsFight", () => {
	test("puts the target of the rotation's turn on the stage", () => {
		const html = render([
			legend(1, { status: "beaten" }),
			legend(2, { name: "Lower One", status: "awake" }),
			legend(3, {
				health: 1_240_000,
				name: "Target One",
				status: "awake",
				top: [{ damage: 9000, name: "Player A", rank: 1, steamId: "765611" }],
			}),
		]);
		expect(html).toContain("Target One");
		expect(html).not.toContain("Lower One");
		expect(html).toContain("Target now");
		expect(html).toContain("62%");
		expect(html).toContain("1,240,000 of 2,000,000");
		expect(html).toContain("Player A");
		expect(html).toContain("Fight now");
	});

	test("a Steam name with a chat colour tag shows the name only (#921)", () => {
		const html = render([
			legend(1, {
				status: "awake",
				top: [
					{
						damage: 9000,
						name: "<#ef8141>Player B",
						rank: 1,
						steamId: "765612",
					},
				],
			}),
		]);
		expect(html).toContain("Player B");
		expect(html).not.toContain("&lt;#ef8141&gt;");
		expect(html).not.toContain("<#ef8141>");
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

	test("a defeated legend has no turn: the next one standing is on the stage (#1614)", () => {
		const html = render(
			[
				legend(1, { name: "Awake One", status: "awake" }),
				legend(3, {
					beatenAt: "2026-12-22T20:54:58.000Z",
					name: "Fallen One",
					status: "beaten",
				}),
				legend(4, { name: "Next Four", status: "awake" }),
			],
			new Date("2026-12-25T09:50:00.000Z")
		);
		expect(html).toContain("Next Four");
		expect(html).toContain("Target now");
		expect(html).toContain('role="progressbar"');
		expect(html).not.toContain("Awake One");
		expect(html).not.toContain("Fallen One");
	});

	test("before any wakes, the next one waits without a bar", () => {
		const html = render([legend(2), legend(1, { name: "First Up" })]);
		expect(html).toContain("Up next");
		expect(html).toContain("First Up");
		expect(html).toContain("Wakes");
		expect(html).not.toContain('role="progressbar"');
		expect(html).not.toContain("Fight now");
	});

	test("a wake time that is not a date leaves the wake line out", () => {
		const html = render([legend(1, { name: "First Up", wakesAt: "soon" })]);
		expect(html).toContain("Up next");
		expect(html).not.toContain("rotl-fight-wakes");
		expect(html).toContain("Three orders a day start when");
	});

	test("the community fight: phase, orders, vote, reward track, news", () => {
		const html = render([legend(1, { fight: fight(), status: "awake" })]);
		expect(html).toContain("Armour");
		expect(html).toContain("Last stand");
		expect(html).toContain('aria-current="step"');
		expect(html).toContain("Its weak point hurts it more.");
		expect(html).toContain("rotl-fight-bar-mark");
		expect(html).toContain("Today&#x27;s orders");
		// The rules of late orders and of the day's end are told (#3681).
		const words = html.replaceAll("<!-- -->", "");
		expect(words).toContain("more than 6 hours into its day");
		expect(words).toContain("Progress for the day stops at 12:00 UTC.");
		expect(html).toContain("1 of 2 filled");
		expect(html).toContain("Beat its robot 100 times");
		expect(html).toContain("38 of 100");
		// 12,345 is past the goal: the bar stops at 100%.
		expect(html).toContain("12.3K of 10K");
		expect(html).toContain("Filled");
		expect(html).toContain("Vote: how do we fight Legend 1?");
		expect(html).toContain("75%");
		expect(html).toContain("Sign in to vote");
		expect(html).toContain("You and your reward");
		for (const tier of LEGEND_TIERS) {
			expect(html).toContain(tier.label);
		}
		expect(words).toContain("Tier 4 of 4, not started.");
		expect(html).toContain("Fight news");
	});

	test("a closed vote leaves the board and names the modifier", () => {
		const closed = fight({
			vote: { ...fight().vote, open: false, winner: "bounty" },
		});
		const html = render([legend(1, { fight: closed, status: "awake" })]);
		expect(html).not.toContain("Vote: how do we fight");
		expect(html).toContain("Voted");
		expect(html).toContain("Bounty");
	});

	test("before it wakes, the orders say when they start", () => {
		const html = render([legend(1, { name: "First Up" })]);
		expect(html).toContain("Three orders a day start when First Up wakes");
		expect(html).not.toContain("Vote: how do we fight");
	});

	test("a fresh heal ticks the bar up in green, with its line in the news", () => {
		const html = render([
			legend(1, {
				fight: fight({ heals: [heal()] }),
				health: 1_002_000,
				status: "awake",
			}),
		]);
		expect(html).toContain("rotl-fight-bar-heal");
		expect(html).toContain("+2,000 HP, Repair crew");
		expect(html).toContain("data-heal");
		expect(html).toContain("Heal One healed 2,000 HP: Repair crew");
	});

	test("an old heal stays in the news but not on the bar", () => {
		const old = heal({ at: "2026-12-19T08:00:00.000Z" });
		const html = render([
			legend(1, { fight: fight({ heals: [old] }), status: "awake" }),
		]);
		expect(html).not.toContain("rotl-fight-bar-heal");
		expect(html).toContain("Heal One healed 2,000 HP: Repair crew");
	});

	test("the escort's bar and the sabotage line show while they last", () => {
		const html = render([
			legend(1, {
				fight: fight({
					escort: {
						healPerHour: 5000,
						hp: 12_000,
						maxHp: 20_000,
						name: "Field Medic",
					},
					sabotage: { endsAt: ENDS, label: "Sabotage" },
				}),
				name: "Guarded One",
				status: "awake",
			}),
		]);
		expect(html).toContain("Field Medic");
		expect(html).toContain("12,000 of 20,000 HP");
		expect(html).toContain("Heals Guarded One 5,000 HP an hour");
		expect(html).toContain("rotl-fight-sabotage");
		expect(html).toContain("Speeds up its regen");
	});

	test("an older API without heal fields still renders the fight", () => {
		const { escort, heals, sabotage, ...old } = fight();
		const html = render([
			legend(1, { fight: old as LegendFight, status: "awake" }),
		]);
		expect(html).toContain("Fight news");
		expect(html).not.toContain("rotl-fight-bar-heal");
		expect(html).not.toContain("rotl-fight-escort");
		expect(html).not.toContain("rotl-fight-sabotage");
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

	test("heal tick: from the health before to now, fresh only", () => {
		const now = Date.parse("2026-12-19T09:50:00.000Z");
		const tick = healTick([heal()], 1_002_000, 2_000_000, now);
		expect(tick?.from).toBe(50);
		expect(tick?.to).toBe(50.1);
		expect(tick?.text).toBe("+2,000 HP, Repair crew");
		const old = heal({ at: "2026-12-19T09:30:00.000Z" });
		expect(healTick([old], 1_002_000, 2_000_000, now)).toBeNull();
		expect(healTick([], 1_002_000, 2_000_000, now)).toBeNull();
		expect(healTickText(1500, "missed order")).toBe("+1,500 HP, Missed order");
	});

	test("feed: heals join the news newest first, a posted heal once", () => {
		const news = [
			{ at: "2026-12-19T09:00:00.000Z", id: "n1", text: "Down.", title: "A" },
			{
				at: "2026-12-19T09:40:00.000Z",
				id: "n2",
				text: "Heal Two healed 1 HP: x",
				title: "B",
			},
		];
		const feed = fightFeed(news, [
			heal(),
			heal({ id: "h2", text: "Heal Two healed 1 HP: x" }),
		]);
		expect(feed.map((line) => line.id)).toEqual(["heal-h1", "n2", "n1"]);
		expect(feed[0]?.heal).toBe(true);
		expect(feed[0]?.title).toBe("Heal One healed 2,000 HP: Repair crew");
	});

	test("healing prevented: the stats' total, none for zero or an older API", () => {
		expect(healPreventedText({ healPrevented: 12_000 })).toBe(
			"Healing prevented 12,000 HP"
		);
		expect(healPreventedText({ healPrevented: 0 })).toBeNull();
		expect(healPreventedText({})).toBeNull();
		expect(healPreventedText(undefined)).toBeNull();
	});
});
