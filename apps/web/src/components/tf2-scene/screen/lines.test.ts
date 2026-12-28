import { describe, expect, test } from "bun:test";
import { PLUS_HEART } from "@hype/contracts/role-marks";

import {
	chatNameRuns,
	fakeItemRuns,
	formatNumber,
	hudColor,
	joinMessageRuns,
	levelBar,
	levelHudLines,
	progression,
	sayLineRuns,
	targetHudColor,
	targetHudLines,
	teamTag,
} from "./lines";

const text = (runs: { text: string }[]) => runs.map((run) => run.text).join("");

describe("formatNumber", () => {
	test("puts commas between thousands", () => {
		expect(formatNumber(0)).toBe("0");
		expect(formatNumber(999)).toBe("999");
		expect(formatNumber(1000)).toBe("1,000");
		expect(formatNumber(1_234_567)).toBe("1,234,567");
		expect(formatNumber(-20_000)).toBe("-20,000");
	});
});

describe("chat line", () => {
	const player = {
		customTag: "Pyro Main",
		customTagColor: "ff8800",
		level: 5,
		name: "Ann",
		plus: true,
		prefix: 1,
		team: "red" as const,
	};
	test("prefix, heart, tag without brackets, name in team colour", () => {
		expect(chatNameRuns(player)).toEqual([
			{ color: "#B0C3D9", text: "Lvl 5 " },
			{ color: "#FFFFFF", text: "| " },
			{ color: "#EF4293", text: PLUS_HEART },
			{ color: "#FF8800", text: "Pyro Main " },
			{ color: "#B8383B", text: "Ann" },
		]);
	});
	test("a Titan+ prefix colour paints the prefix, never a special tag", () => {
		const painted = { ...player, prefixColor: "8cc152" };
		expect(chatNameRuns(painted).slice(0, 2)).toEqual([
			{ color: "#8CC152", text: "Lvl 5 " },
			{ color: "#8CC152", text: "| " },
		]);
		expect(chatNameRuns({ ...painted, plus: false })[0]?.color).toBe("#B0C3D9");
		expect(chatNameRuns({ ...painted, prefix: 21 })[0]?.color).toBe("#FF8AC6");
	});
	test("an unset tag colour is white; BLU name colour", () => {
		const runs = chatNameRuns({
			...player,
			customTagColor: "",
			prefix: -1,
			team: "blu",
		});
		expect(runs[1]).toEqual({ color: "#FFFFFF", text: "Pyro Main " });
		expect(runs[2]).toEqual({ color: "#5885A2", text: "Ann" });
	});
	test("say line ends with a white divider and message", () => {
		const runs = sayLineRuns({ ...player, prefix: -1 }, "gg");
		expect(text(runs)).toBe(`${PLUS_HEART}Pyro Main Ann : gg`);
		expect(runs.at(-1)).toEqual({ color: "#FFFFFF", text: "gg" });
	});
	test("rainbow tag, name and message with Titan+ (#168), never the join message", () => {
		const rainbow = {
			...player,
			customTag: "Me",
			prefix: -1,
			rainbowMessage: true,
			rainbowName: true,
			rainbowTag: true,
		};
		const runs = sayLineRuns(rainbow, "gg");
		expect(text(runs)).toBe(`${PLUS_HEART}Me Ann : gg`);
		expect(runs.map((run) => run.color)).toEqual([
			"#EF4293",
			"#FF6B6B",
			"#C58BFF",
			"#FF6B6B",
			"#69DB7C",
			"#C58BFF",
			"#FFFFFF",
			"#FF6B6B",
			"#C58BFF",
		]);
		expect(sayLineRuns({ ...rainbow, plus: false }, "gg")).toHaveLength(4);
		expect(joinMessageRuns(rainbow, "{name} is here")).toEqual(
			joinMessageRuns({ ...player, customTag: "Me" }, "{name} is here")
		);
	});
	test("a team's own tag, with the shared one for what it leaves empty", () => {
		const shared = { color: "ff8800", tag: "Pyro Main" };
		expect(teamTag(shared, { color: "", tag: "" })).toEqual({
			customTag: "Pyro Main",
			customTagColor: "ff8800",
		});
		expect(teamTag(shared, { color: "", tag: "Red Pyro" })).toEqual({
			customTag: "Red Pyro",
			customTagColor: "ff8800",
		});
		expect(teamTag(shared, { color: "00ff00", tag: "" })).toEqual({
			customTag: "Pyro Main",
			customTagColor: "00ff00",
		});
	});
	test("a join message: the styled name in white, no prefix", () => {
		const runs = joinMessageRuns(player, "Hide, {name} is here!");
		expect(runs).toEqual([
			{ color: "#FFFFFF", text: "Hide, " },
			{ color: "#EF4293", text: PLUS_HEART },
			{ color: "#FF8800", text: "Pyro Main " },
			{ color: "#FFFFFF", text: "Ann" },
			{ color: "#FFFFFF", text: " is here!" },
		]);
		expect(joinMessageRuns(player, "Hello")).toEqual([]);
		expect(joinMessageRuns(player, "")).toEqual([]);
	});
});

describe("HUD", () => {
	test("target HUD lines", () => {
		expect(
			targetHudLines({ hudStatus: "Titan+", level: 1500, status: " hi " })
		).toEqual(["Level 1,500 Titan+", "hi"]);
		expect(targetHudLines({ hudStatus: "", level: 3, status: "" })).toEqual([
			"Level 3",
		]);
	});
	test("HUD colour needs Titan+ and a colour", () => {
		expect(hudColor(true, "00ff00")).toBe("#00FF00");
		expect(hudColor(true, "")).toBe("#FFFFFF");
		expect(hudColor(false, "00ff00")).toBe("#FFFFFF");
	});
	test("the target HUD is grey without a colour", () => {
		expect(targetHudColor(true, "00ff00")).toBe("#00FF00");
		expect(targetHudColor(true, "")).toBe("#D7D7D7");
		expect(targetHudColor(false, "00ff00")).toBe("#D7D7D7");
	});
	test("progression (TitanLevel_Progress)", () => {
		expect(progression(4200)).toEqual({ current: 200, span: 1000 });
		expect(progression(25_000)).toEqual({ current: 0, span: 1000 });
		expect(progression(66_000)).toEqual({ current: 1000, span: 20_000 });
		expect(progression(199_566_000)).toEqual({ current: 1000, span: 40_000 });
	});
	test("level bar always fills its first cell", () => {
		expect(levelBar("0", 0)).toBe(`0 ▬${"  ".repeat(9)}`);
		expect(levelBar("500", 50)).toBe(`500 ${"▬".repeat(6)}${"  ".repeat(4)}`);
	});
	test("level HUD modes", () => {
		const base = { level: 5, percent: false, plus: true, score: 4250 };
		expect(levelHudLines({ ...base, mode: 1 })).toEqual([
			"Level 5 Titan+",
			`250 ▬▬▬${"  ".repeat(7)} 1,000`,
		]);
		expect(levelHudLines({ ...base, mode: 2, percent: true })).toEqual([
			"Level 5 Titan+",
			"250/1,000 (25.0%)",
		]);
		expect(levelHudLines({ ...base, mode: 4 })).toEqual(["250/1,000"]);
		expect(levelHudLines({ ...base, mode: 5 })).toEqual(["Level 5 Titan+"]);
		expect(levelHudLines({ ...base, mode: 0 })).toEqual([]);
	});
});

test("fake item line (fakeitem.sp)", () => {
	expect(
		fakeItemRuns({
			item: "Team Captain",
			method: "has unboxed:",
			name: "Ann",
			qualityColor: "#8650AC",
			team: "blu",
		})
	).toEqual([
		{ color: "#99CCFF", text: "Ann" },
		{ color: "#FBECCB", text: " has unboxed: " },
		{ color: "#8650AC", text: "Team Captain" },
	]);
});
