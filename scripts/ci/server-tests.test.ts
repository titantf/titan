import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { inLines } from "./server-lines";
import {
	advice,
	matches,
	plan,
	pluginTestNames,
	pluginTests,
	pushPaths,
	type Read,
	reader,
	sourcesOf,
	takesPatch,
	whyFirst,
} from "./server-tests";

const S = "game/tf/addons/sourcemod/scripting";
const DATA = "game/tf/addons/sourcemod/gamedata";
const FILES = new Map([
	[
		`${S}/tests/test-coins.sp`,
		'#include <sourcemod>\n#include "harness.sp"\n#include "../titan-economy/coins.sp"\n',
	],
	[
		`${S}/tests/test-hud.sp`,
		'#include "harness.sp"\n  #tryinclude <titan/hud>\n// #include "../titan-economy/coins.sp"\n',
	],
	[
		`${S}/tests/test-titan-robotweapons.sp`,
		'#include "harness.sp"\n#include "titan-robotweapons/wear.sp"\n',
	],
	[`${S}/tests/harness.sp`, ""],
	[`${S}/titan-economy/coins.sp`, '#include "coins-round"\n'],
	[`${S}/titan-economy/coins-round.inc`, "// rounds"],
	[`${S}/include/titan/hud.inc`, "#include <titan/colors>\n"],
	[`${S}/include/titan/colors.inc`, '#include "hud.inc"\n'],
	[`${S}/titan-robotweapons/wear.sp`, 'new GameData("tf2.titan");'],
	[`${S}/titan-hud/draw.sp`, "void Draw() {}"],
	[`${S}/titan-server/hooks.sp`, "DynamicDetour d;"],
]);
const read: Read = (path) => FILES.get(path);
const OWN_PLACE = /^ {2}group: .*github\.run_id/m;
const NAMES = ["coins", "hud", "titan-robotweapons"];
const testsOf = (...changed: string[]) => pluginTests(changed, NAMES, read);

describe("the plugin tests of a change", () => {
	test("are those that include a changed file, also through another file", () => {
		expect(testsOf(`${S}/titan-economy/coins.sp`)).toEqual(["coins"]);
		expect(testsOf(`${S}/titan-economy/coins-round.inc`)).toEqual(["coins"]);
		expect(testsOf(`${S}/include/titan/colors.inc`)).toEqual(["hud"]);
		expect(testsOf(`${S}/tests/test-hud.sp`)).toEqual(["hud"]);
	});

	test("are none when no test reads the file", () => {
		expect(testsOf(`${S}/titan-hud/draw.sp`, "docs/README.md")).toEqual([]);
		expect(testsOf()).toEqual([]);
	});

	test("read the gamedata that their sources name", () => {
		expect(testsOf(`${DATA}/tf2.titan.txt`)).toEqual(["titan-robotweapons"]);
		expect(testsOf(`${DATA}/titan.wrench.txt`)).toEqual([]);
	});

	test("one test tries what all of them run with", () => {
		for (const tool of [
			`${S}/tests/harness.sp`,
			"game/tests/plugin-tests.sh",
			".github/workflows/plugin-tests.yml",
		]) {
			expect(testsOf(tool)).toEqual(["titan-robotweapons"]);
		}
		expect(
			testsOf("game/tests/plugin-tests.sh", `${S}/tests/test-hud.sp`)
		).toEqual(["hud", "titan-robotweapons"]);
	});
});

describe("what waits for its test before the push", () => {
	test("money, trades and saved player data", () => {
		for (const file of [
			"titan-api.sp",
			"titan-api/outbox.sp",
			"titan-casino/jackpot.sp",
			"titan-economy/coins.sp",
			"titan-items/trade.sp",
			"titan-missions/sidequest-lifecycle.sp",
			"include/titan/events/items.inc",
			"include/titan/store.inc",
		]) {
			expect(whyFirst(`${S}/${file}`), file).toContain("saved");
		}
	});

	test("code that calls the game's memory, and its addresses", () => {
		const hook = "DHookEnableDetour(d, false, Pre);";
		expect(whyFirst(`${S}/titan-server/edicts.sp`, hook)).toContain("crash");
		expect(
			whyFirst("game/server/plugins/x/x.sp", "SDKCall(h, client);")
		).toContain("crash");
		expect(whyFirst(`${DATA}/tf2.titan.txt`)).toContain("crash");
	});

	test("nothing else", () => {
		expect(
			whyFirst(`${S}/titan-hud/draw.sp`, "void Draw() {}")
		).toBeUndefined();
		expect(whyFirst(`${S}/titan-itemsets.sp`)).toBeUndefined();
		expect(whyFirst(`${S}/tests/test-hooks.sp`, "SDKCall(h);")).toBeUndefined();
		expect(whyFirst("docs/dhooks.md", "DHook")).toBeUndefined();
		expect(whyFirst("apps/server/src/titan-economy/x.ts")).toBeUndefined();
	});
});

test("paths match as GitHub matches them", () => {
	expect(matches("a/**", "a/b/c.sp")).toBe(true);
	expect(matches("a/*.sp", "a/b.sp")).toBe(true);
	expect(matches("a/*.sp", "a/b/c.sp")).toBe(false);
	expect(matches("a/b**", "a/b-c/d.sh")).toBe(true);
	expect(matches("a/b.sp", "a/bxsp")).toBe(false);
	expect(matches("a/b.sp", "x/a/b.sp")).toBe(false);
});

describe("the plan of a change", () => {
	const USES =
		"jobs:\n  line:\n    uses: ./.github/workflows/server-lines.yml\n";
	const onPush = (path: string, more = "") =>
		`on:\n  push:\n    paths:\n      - ${path}\n${USES}${more}`;
	const workflows = new Map([
		["ci.yml", "on:\n  push:\njobs: {}\n"],
		["hooks.yml", onPush(`${S}/titan-server/*.sp`, "# apply-patch.sh\n")],
		["hud-look.yml", onPush(`${S}/titan-hud/**`)],
		["law.yml", onPush(`${S}/titan-api/law.sp`)],
		["plugin-tests.yml", onPush(`${S}/**`, "# apply-patch.sh\n")],
		["slow.yml", `on:\n  workflow_dispatch:\n${USES}`],
	]);
	const planOf = (...changed: string[]) =>
		plan(changed, workflows, NAMES, read);

	test("a plugin without money or hooks waits for nothing", () => {
		const made = planOf(`${S}/titan-hud/draw.sp`);
		expect(made.before).toEqual({ files: [], tests: [] });
		expect(made.after).toEqual({ files: ["hud-look.yml"], tests: [] });
		expect(advice(made)).toEqual([
			"No server test to wait for before the push.",
			"These start by themselves after the push:",
			"  hud-look.yml",
		]);
	});

	test("only the tests of the money and the hooks come first", () => {
		const made = planOf(
			`${S}/titan-economy/coins.sp`,
			`${S}/titan-server/hooks.sp`,
			`${S}/include/titan/hud.inc`
		);
		expect(made.before).toEqual({ files: ["hooks.yml"], tests: ["coins"] });
		expect(made.after).toEqual({
			files: ["hooks.yml"],
			tests: ["coins", "hud"],
		});
		expect(made.untested).toEqual([]);
		const text = advice(made).join("\n");
		expect(text).toContain('plugin-tests.yml -f plugins="coins" -f patch=');
		expect(text).toContain("gh workflow run hooks.yml -f patch=");
	});

	test("it says when no server test can try a file before the push", () => {
		const made = planOf(`${S}/titan-api/law.sp`, `${S}/titan-store/buy.sp`);
		expect(made.before).toEqual({ files: [], tests: [] });
		expect(made.untested).toHaveLength(2);
		expect(made.after.files).toEqual(["law.yml"]);
		expect(advice(made).join("\n")).toContain("No server test can try these");
	});

	test("a change outside the game starts none", () => {
		expect(advice(planOf("apps/web/src/app/page.tsx"))).toEqual([
			"No server test to wait for before the push.",
			"No server test starts after the push.",
		]);
	});
});

describe("in this repository", () => {
	const text = (file: string) =>
		readFileSync(`.github/workflows/${file}`, "utf8");
	const files = reader();
	const sources = new Set(
		pluginTestNames().flatMap((name) => [
			...sourcesOf(`${S}/tests/test-${name}.sp`, files),
		])
	);

	test("every source of a plugin test starts plugin-tests.yml", () => {
		expect(pluginTestNames().length).toBeGreaterThan(150);
		// A plugin's own file, not only the tests: the includes were followed.
		expect(sources).toContain(`${S}/titan-robotweapons/pure.sp`);
		const paths = pushPaths(text("plugin-tests.yml"));
		const missed = [...sources].filter(
			(file) => !paths.some((pattern) => matches(pattern, file))
		);
		expect(missed).toEqual([]);
	});

	test("the job that chooses has every source of a plugin test", () => {
		const folders = ["game/server/plugins/", "game/tf/addons/sourcemod/"];
		for (const folder of folders) {
			expect(text("plugin-tests.yml")).toContain(
				`            ${folder.slice(0, -1)}\n`
			);
		}
		const outside = [...sources].filter(
			(file) => !folders.some((folder) => file.startsWith(folder))
		);
		expect(outside).toEqual([]);
	});

	test("a run with a change that is not pushed never takes the place of a push", () => {
		const shared = readdirSync(".github/workflows")
			.filter((file) => file.endsWith(".yml"))
			.map((file) => [file, text(file)] as const)
			.filter(
				([, yml]) =>
					inLines(yml) && takesPatch(yml) && pushPaths(yml).length > 0
			)
			.filter(([, yml]) => !OWN_PLACE.test(yml))
			.map(([file]) => file);
		expect(shared).toEqual([]);
	});
});
