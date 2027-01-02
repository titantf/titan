import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { YAML } from "bun";
import { filesOf, gamePaths, trialScope } from "./trial-scope";

const WORKFLOWS = join(import.meta.dir, "../../.github");
const GAME = gamePaths(join(WORKFLOWS, "paths-filter.yml"));
const ALL_GROUPS = [0, 1, 2, 3, 4];

const line = (path: string, before = path) =>
	`diff --git a/${before} b/${path}`;

/** The choice for these files: its parts in order, and its groups. */
function chosen(files: string[], parts = "lint auto", groups = "auto") {
	const scope = trialScope(
		files.map((file) => line(file)),
		parts,
		groups,
		GAME
	);
	return { ...scope, parts: scope.parts.sort().join(" ") };
}

const FULL = "build lint plugins tests types";
const PAGE = "apps/web/src/components/shop/card.tsx";
const PLUGIN = "game/tf/addons/sourcemod/scripting/titan-mvm.sp";

describe("the parts a change can break", () => {
	test("each kind of file has its own", () => {
		for (const [file, parts] of [
			[PAGE, "build lint tests types"],
			["apps/web/src/lib/money.test.ts", "lint tests types"],
			["apps/web/public/art/cards/one.png", "build lint tests"],
			["apps/native/src/app/index.tsx", "lint tests types"],
			["apps/trade-bot/src/processor.ts", "lint tests types"],
			["apps/fumadocs/content/docs/index.mdx", "build lint plugins tests"],
			[PLUGIN, "lint plugins tests"],
			["scripts/game/lint.sh", "lint plugins tests"],
			["docs/game/SLENDER.md", "lint plugins tests"],
			["docs/DEVELOPMENT.md", "lint tests"],
			["README.md", "lint tests"],
			[".github/workflows/regen.yml", "lint tests"],
			[".github/workflows/saysounds.yml", "lint plugins tests"],
			["scripts/ci/web-shots-shop.mjs", "lint"],
			["scripts/hygiene/hygiene.test.ts", "lint"],
		] as const) {
			expect([file, chosen([file]).parts]).toEqual([file, parts]);
		}
	});

	test("several files: all that one of them can break", () => {
		expect(chosen([PAGE, "scripts/ci/web-shots-shop.mjs"]).parts).toBe(
			"build lint tests types"
		);
		expect(chosen([PAGE, PLUGIN]).parts).toBe(FULL);
	});

	test("code that the game's tests read brings the plugins", () => {
		for (const file of [
			"apps/server/src/services/inventory/items.ts",
			"packages/game-contract/src/index.ts",
			"packages/contracts/src/shop.ts",
			"apps/web/src/app/(site)/shop/page.tsx",
		]) {
			expect([file, chosen([file]).parts]).toEqual([file, FULL]);
		}
	});

	test("without the list of the game's files the plugins always run", () => {
		expect(trialScope([line(PAGE)], "lint auto", "auto", null).parts).toContain(
			"plugins"
		);
		expect(gamePaths(join(WORKFLOWS, "no-such-file.yml"))).toBeNull();
		expect(GAME).toContain("game/**");
	});

	test("the first file that asked for a part is named", () => {
		expect(chosen([PAGE, PLUGIN]).why).toEqual({
			build: PAGE,
			plugins: PLUGIN,
			tests: PAGE,
			types: PAGE,
		});
	});
});

describe("everything runs", () => {
	test("for shared settings, the lockfile, the test setup and files nobody knows", () => {
		for (const file of [
			"package.json",
			"apps/web/package.json",
			"apps/web/tsconfig.json",
			"bun.lock",
			"bunfig.toml",
			"turbo.json",
			"biome.json",
			"patches/next@16.5.2.patch",
			"packages/config/tsconfig.base.json",
			"apps/server/.env.schema",
			"tests/quarantine.json",
			"scripts/ci/test-group.sh",
			"scripts/ci/trial-scope.ts",
			"scripts/supply/new.ts",
			"apps/new-app/src/index.ts",
			"packages/new/src/index.ts",
			"something.new",
		]) {
			const { groups, outside, parts } = chosen([PAGE, file]);
			expect([file, parts]).toEqual([file, FULL]);
			expect(groups).toEqual(ALL_GROUPS);
			expect(outside).toBe(false);
		}
	});

	test("without a list of the files, or with a line that cannot be read", () => {
		const quoted = 'diff --git "a/docs/\\303\\251.md" "b/docs/\\303\\251.md"';
		for (const lines of [[], [line(PLUGIN), quoted]]) {
			expect(filesOf(lines)).toBeNull();
			const scope = trialScope(lines, "lint auto", "auto", GAME);
			expect(scope.parts.sort().join(" ")).toBe(FULL);
			expect(scope.groups).toEqual(ALL_GROUPS);
		}
	});
});

describe("the test groups", () => {
	test("money, items, trades, sign-in and the database get all of them", () => {
		for (const file of [
			"apps/server/src/services/commerce/shop.ts",
			"apps/server/src/services/inventory/items.ts",
			"apps/server/src/services/trades/offers.ts",
			"apps/server/src/testing/db.ts",
			"apps/trade-bot/src/processor.ts",
			"packages/auth/src/index.ts",
			"packages/contracts/src/shop.ts",
			"packages/db/src/models/wallet.ts",
		]) {
			const { groups, outside, parts } = chosen([PAGE, PLUGIN, file]);
			expect([file, groups]).toEqual([file, ALL_GROUPS]);
			expect(outside).toBe(false);
			expect(parts).toContain("tests");
		}
	});

	test("without server code group 0 alone", () => {
		const { groups, outside } = chosen([PAGE, PLUGIN, "README.md"]);
		expect(groups).toEqual([0]);
		expect(outside).toBe(true);
	});

	test("a file that moved counts with both its names", () => {
		const moved = line("apps/web/src/a.ts", "packages/db/src/a.ts");
		const { groups, parts } = trialScope([moved], "auto", "auto", GAME);
		expect(groups).toEqual(ALL_GROUPS);
		expect(parts).toContain("build");
	});
});

describe("what the caller names", () => {
	test("parts are taken as they are", () => {
		expect(chosen([PLUGIN], "types build").parts).toBe("build types");
		expect(chosen(["bun.lock"], "lint").parts).toBe("lint");
		expect(chosen([PLUGIN], "auto types").parts).toBe("plugins tests types");
		const all = "types tests lint build plugins";
		expect(chosen(["README.md"], all).parts).toBe(FULL);
	});

	test("groups too, and they bring the tests", () => {
		const some = chosen(["scripts/hygiene/a.test.ts"], "lint auto", "[2, 3]");
		expect(some.groups).toEqual([2, 3]);
		expect(some.parts).toBe("lint tests");
		const all = chosen([PAGE], "tests", "[0,1,2,3,4]");
		expect(all.groups).toEqual(ALL_GROUPS);
		expect(all.outside).toBe(false);
	});

	test("group 0 alone repeats the one that the change had", () => {
		expect(chosen([PAGE], "tests", "[0]").outside).toBe(true);
		const server = "apps/server/src/app.ts";
		expect(chosen([server], "tests", "[0]").outside).toBe(false);
	});
});

interface Job {
	concurrency?: Record<string, unknown>;
	if?: string;
}

describe("try.yml", () => {
	const text = readFileSync(join(WORKFLOWS, "workflows/try.yml"), "utf8");
	const { concurrency, jobs, on } = YAML.parse(text) as {
		concurrency: Record<string, unknown>;
		jobs: Record<string, Job>;
		on: { workflow_dispatch: { inputs: Record<string, { default: string }> } };
	};

	test("chooses by itself unless the caller names parts or groups", () => {
		const { change, groups, parts } = on.workflow_dispatch.inputs;
		expect(parts?.default).toBe("lint auto");
		expect(groups?.default).toBe("auto");
		expect(change?.default).toBe("");
	});

	test("a newer trial cancels one of the same name, never one without a name", () => {
		expect(concurrency).toEqual({
			"cancel-in-progress": true,
			group:
				// biome-ignore lint/suspicious/noTemplateCurlyInString: an expression of GitHub
				"${{ inputs.change && format('try-change-{0}', inputs.change) || format('try-run-{0}', github.run_id) }}",
		});
	});

	test("each part with a line runs only when it was chosen, and cancels nobody", () => {
		const { lines, ...rest } = jobs;
		expect(lines).toBeDefined();
		expect(Object.keys(rest).sort()).toEqual([
			"build",
			"plugins",
			"tests",
			"types",
		]);
		for (const [name, job] of Object.entries(rest)) {
			expect(job.if).toContain(
				`contains(needs.lines.outputs.parts, '${name}')`
			);
			expect(job.concurrency?.queue).toBe("max");
			expect(job.concurrency?.["cancel-in-progress"]).toBeUndefined();
		}
	});
});
