// Engineer robots without a nest (titantf/titan#3266): TF2 leaves an Engineer robot at its spawn until the map
// has a bot_hint_engineer_nest that is on. The maps below have none (or none that is ever on), so there every
// Engineer robot needs another job. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MVM = join(import.meta.dir, "..", "..", "game", "custom", "mvm");
const FOLDERS = ["population", "population-community"];
/** The maps without a nest, read from the entities of every map in the pool. */
const NO_NEST = [
	"mvm_adventure_of_30wave_ep5",
	"mvm_coaltown",
	"mvm_condemned_b4a",
	"mvm_hangtown_v1_3",
	"mvm_hellgate",
	"mvm_processingv1",
	"mvm_roughneck",
];
/** Its three nests start off and nothing on the map turns them on. */
const NESTS_OFF = "mvm_turntabled_a3";
const TOKEN = /\/\/[^\n]*|"[^"]*"|[{}]|[^\s{}"]+/gu;
/** A key of an Engineer robot; the templates of the shared files say it in their name. */
const ENGINEER = /^(?:class engineer|template .*engineer.*)$/u;
const FETCH = "action fetchflag";
const MOBBER = "behaviormodifiers mobber";
const KEEP_SQUAD = "shouldpreservesquad 1";
const NESTS_ON = "EntFire(`sentry_nest_*`, `Enable`)";
const WAVE_SPAWN = /^[ \t]*WaveSpawn\b/gimu;
const NEWLINE = /\n/gu;

interface Block {
	bots: number;
	keys: string[];
	/** A robot behind the leader of a squad that stays together. */
	member: boolean;
	name: string;
	start: number;
}

/** The robots and the templates of a popfile. */
function robotsOf(text: string) {
	const bots: Block[] = [];
	const templates = new Map<string, string[]>();
	const open: Block[] = [];
	let key = "";
	for (const match of text.matchAll(TOKEN)) {
		const [token] = match;
		if (token.startsWith("//") || token.startsWith("[")) {
			continue;
		}
		const word = token.replaceAll('"', "").toLowerCase();
		const outer = open.at(-1);
		if (token === "{") {
			const block: Block = {
				bots: 0,
				keys: [],
				member: false,
				name: key,
				start: match.index,
			};
			if (key === "tfbot") {
				bots.push(block);
				if (outer?.name === "squad") {
					block.member = outer.bots > 0 && outer.keys.includes(KEEP_SQUAD);
					outer.bots += 1;
				}
			} else if (outer?.name === "templates") {
				templates.set(key, block.keys);
			}
			open.push(block);
			key = "";
		} else if (token === "}") {
			open.pop();
			key = "";
		} else if (key === "") {
			key = word;
		} else {
			outer?.keys.push(`${key} ${word}`);
			key = "";
		}
	}
	return { bots, templates };
}

/** The lines of the Engineer robots of a popfile that would wait at their spawn for ever. */
function idleEngineers(text: string): number[] {
	const { bots, templates } = robotsOf(text);
	const idle: number[] = [];
	for (const bot of bots) {
		const base = bot.keys.find((entry) => entry.startsWith("template "));
		const keys = [
			...bot.keys,
			...(templates.get(base?.slice("template ".length) ?? "") ?? []),
		];
		// A squad member follows its leader; as a Mobber it goes for the bomb when it becomes the leader.
		const follows = bot.member && keys.includes(MOBBER);
		if (
			keys.some((entry) => ENGINEER.test(entry)) &&
			!follows &&
			!keys.includes(FETCH)
		) {
			const above = text.slice(0, bot.start).match(NEWLINE)?.length ?? 0;
			idle.push(above + 1);
		}
	}
	return idle;
}

/** Every popfile of a map, as [name, text]. */
function popfilesOf(map: string): [string, string][] {
	return FOLDERS.flatMap((folder) =>
		readdirSync(join(MVM, folder))
			.filter((file) => file.endsWith(".pop"))
			.filter((file) => file === `${map}.pop` || file.startsWith(`${map}_`))
			.map((file): [string, string] => [
				file,
				readFileSync(join(MVM, folder, file), "utf8"),
			])
	);
}

describe("Engineer robots on maps without a nest (#3266)", () => {
	test("the rule tells an idle Engineer from a busy one", () => {
		const bot = (inside: string) => `Wave\n{\n\tTFBot\n\t{\n${inside}\n\t}\n}`;
		expect(idleEngineers(bot("Class Engineer"))).toEqual([4]);
		expect(idleEngineers(bot("Template T_TFBot_Engineer_Sentry"))).toEqual([4]);
		expect(idleEngineers(bot("Class Engineer\nAction FetchFlag"))).toEqual([]);
		expect(
			idleEngineers(bot('Class "Engineer"\nAction FetchFlag [$SIGSEGV]'))
		).toEqual([]);
		expect(
			idleEngineers(bot("Class Engineer\nBehaviorModifiers Mobber"))
		).toEqual([4]);
		expect(idleEngineers(bot("Class Soldier\nClassIcon engineer"))).toEqual([]);
	});

	test("a squad member with an Engineer template follows its leader", () => {
		const squad = (keep: string) =>
			`Templates { Zed { Class Engineer BehaviorModifiers Mobber } }
Squad { ${keep}
TFBot { Class Heavy }
TFBot { Template Zed } }`;
		expect(idleEngineers(squad("ShouldPreserveSquad 1"))).toEqual([]);
		expect(idleEngineers(squad(""))).toEqual([4]);
	});

	for (const map of NO_NEST) {
		test(`${map}: every Engineer robot has a job`, () => {
			const bad = popfilesOf(map).flatMap(([file, text]) =>
				idleEngineers(text).map((line) => `${file}:${line}`)
			);
			expect(bad).toEqual([]);
		});
	}

	test(`${NESTS_OFF}: a wave with Engineer robots turns the nests on`, () => {
		const popfiles = popfilesOf(NESTS_OFF);
		expect(popfiles.length).toBeGreaterThan(0);
		let checked = 0;
		for (const [file, text] of popfiles) {
			for (const spawn of text.split(WAVE_SPAWN).slice(1)) {
				if (idleEngineers(`WaveSpawn${spawn}`).length > 0) {
					checked += 1;
					expect(`${file}: ${spawn.includes(NESTS_ON)}`).toBe(`${file}: true`);
				}
			}
		}
		expect(checked).toBe(2);
	});
});
