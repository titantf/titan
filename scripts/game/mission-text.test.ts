// The game reads a popfile with a missing value or a lost bracket without stopping: robots join with no
// class, side squads never come and whole waves are gone (titantf/titan#2070, #2255). So a new one fails here.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { missionFaults } from "./mission-text";

const MVM = join(import.meta.dir, "..", "..", "game", "custom", "mvm");
const FOLDERS = [
	"population",
	"population-community",
	"potato-memes/scripts/population",
];

/** Every popfile the servers install, robot lists too. */
const popfiles = FOLDERS.flatMap((folder) =>
	readdirSync(join(MVM, folder))
		.filter((file) => file.toLowerCase().endsWith(".pop"))
		.map((file) => ({
			name: file,
			text: readFileSync(join(MVM, folder, file), "latin1"),
		}))
);

/** The misspelled setting names of mission-fixes.txt, in quotes, that count for every mission. */
const misspelled = readFileSync(join(MVM, "mission-fixes.txt"), "utf8")
	.split("\n")
	.map((row) => row.split("\t"))
	.filter(([file, old]) => file === "*" && old?.startsWith('"'))
	.map(([, old = ""]) => old.toLowerCase());

/** Item names the game does not know (#2370), in lower case. */
const wrongItems = new Set(
	readFileSync(join(MVM, "item-names.txt"), "utf8")
		.split("\n")
		.filter((row) => row.includes("\t") && !row.startsWith("//"))
		.map((row) => row.split("\t")[0] ?? "")
);
const ITEM_LINE =
	/^[ \t]*"?item(?:name)?"?[ \t]+(?:"(?<quoted>[^"\r\n]*)"|(?<bare>[^\s"{}]+))/gimu;

/** A chat line or message of a mission; a colour tag without its `}` hides the rest of the text. */
const TEXT_LINE =
	/^[ \t]*"?(?:line|\w*message)"?[ \t]+"(?<said>[^"\r\n]*)"/gimu;
const OPEN_TAG = /\{[^{}]*(?:\{|$)/u;

describe("popfile text", () => {
	test("finds a missing value and a block the game never reads", () => {
		expect(
			missionFaults(
				'TFBot\n{\n\tT_TFBot_Sniper\n\tHealth 300\n}\nTFBot { "turn to gold" }'
			)
		).toEqual([
			"3: no value for T_TFBot_Sniper",
			"4: no value for 300",
			"6: no value for turn to gold",
		]);
		expect(missionFaults("Templates\n{\n\tMission\n\t{\n\t}\n}")).toEqual([
			"4: mission inside templates",
		]);
		expect(
			missionFaults(
				'Wave // one\n{\n\tName x [$SIGSEGV]\n\tParam\n\t"a\n\tb"\n}'
			)
		).toEqual([]);
	});

	test("finds a value or a block the game does not know", () => {
		expect(
			missionFaults(
				"WaveSpawn\n{\n\tRandomChoise\n\t{\n\t\tTFBot\n\t\t{\n\t\t\tSkill Medium\n\t\t}\n\t}\n}"
			)
		).toEqual([
			"4: wavespawn has no block randomchoise",
			"7: Skill cannot be Medium",
		]);
		expect(
			missionFaults(
				'WaveSpawn\n{\n\tSquad\n\t{\n\t\tTFBot\n\t\t{\n\t\t\tAttributes "AlwaysCrit"\n\t\t\tskill expert\n\t\t}\n\t}\n}'
			)
		).toEqual([]);
	});

	test("finds a robot setting that stands beside its robot", () => {
		expect(
			missionFaults(
				'WaveSpawn\n{\n\tAttributes "AlwaysCrit"\n\tTFBot\n\t{\n\t\tSkill Hard\n\t}\n}'
			)
		).toEqual(["3: Attributes in wavespawn, not in its robot"]);
	});

	test("no popfile has one", () => {
		expect(popfiles.length).toBeGreaterThan(900);
		const faults = popfiles.flatMap(({ name, text }) =>
			missionFaults(text).map((fault) => `${name}:${fault}`)
		);
		expect(faults).toEqual([]);
	});

	test("no chat text has a colour tag without its closing bracket", () => {
		expect(OPEN_TAG.test("{FFFFFFfor this wave")).toBe(true);
		expect(OPEN_TAG.test("{FFFFFF}for {red}this wave")).toBe(false);
		const lines = popfiles.flatMap(({ name, text }) =>
			[...text.matchAll(TEXT_LINE)].map(({ groups }) => ({
				name,
				said: groups?.said ?? "",
			}))
		);
		expect(lines.length).toBeGreaterThan(100);
		expect(lines.filter(({ said }) => OPEN_TAG.test(said))).toEqual([]);
	});

	test("no popfile has a setting name that is known to be misspelled", () => {
		expect(misspelled.length).toBeGreaterThan(10);
		const faults = popfiles.flatMap(({ name, text }) => {
			const lower = text.toLowerCase();
			return misspelled
				.filter((old) => lower.includes(old))
				.map((old) => `${name}: ${old}`);
		});
		expect(faults).toEqual([]);
	});

	test("no popfile has an item name that the game does not know (#2370)", () => {
		expect(wrongItems.size).toBeGreaterThan(200);
		// A mission with weapons of its own may give one of them such a name.
		const faults = popfiles
			.filter(({ text }) => !text.toLowerCase().includes("customweapon"))
			.flatMap(({ name, text }) =>
				[...text.matchAll(ITEM_LINE)]
					.map(({ groups }) => groups?.quoted ?? groups?.bare ?? "")
					.filter((item) => wrongItems.has(item.toLowerCase()))
					.map((item) => `${name}: ${item}`)
			);
		expect(faults).toEqual([]);
	});
});
