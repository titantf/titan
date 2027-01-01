// A setting that a player changes in game reaches every plugin that keeps a copy (#4499). titan-api tells it on the
// next frame: tests/test-titan-api-settings.sp runs that on a server. Here: every plugin that reads a setting either
// listens, or is on the list of those that read it again each time. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const GAME = join(import.meta.dir, "../../game");
const SCRIPTING = join(GAME, "tf/addons/sourcemod/scripting");
const ROOTS = [SCRIPTING, join(GAME, "server/plugins")];

const READS = /\bTitanAPI_GetSetting(?:String)?\(/u;
const LISTENER =
	/\npublic void TitanAPI_OnPlayerSectionUpdated\([^)]*\)\r?\n\{([\s\S]*?)\r?\n\}/u;
/** The value goes straight into a variable that outlives the call. */
const KEEPS = /\b[gs]_\w+\[\w+\](?:\.\w+)? = [^\n]*TitanAPI_GetSetting/u;

/** They ask titan-api each time they need the setting, so they have no copy that can be old. */
const READ_EACH_TIME = [
	"titan-autoplay",
	"titan-challenges",
	"titan-cheats",
	"titan-consumables",
	"titan-content",
	"titan-contracts",
	"titan-deathrun",
	"titan-hop",
	"titan-merchants",
	"titan-saysounds",
	"titan-server",
	"titan-store",
	"unrestricted_fov",
];

/** The source of each plugin: `<name>.sp` and the files in `<name>/`. */
function plugins(): Map<string, string> {
	const all = new Map<string, string>();
	for (const root of ROOTS) {
		for (const file of readdirSync(root)) {
			if (!file.endsWith(".sp")) {
				continue;
			}
			const name = file.slice(0, -3);
			const parts = readdirSync(root).includes(name)
				? readdirSync(join(root, name), { recursive: true })
						.map(String)
						.filter((part) => part.endsWith(".sp"))
						.map((part) => join(name, part))
				: [];
			all.set(
				name,
				[file, ...parts]
					.map((part) => readFileSync(join(root, part), "utf8"))
					.join("\n")
			);
		}
	}
	return all;
}

const read = (name: string) => readFileSync(join(SCRIPTING, name), "utf8");

describe("a setting changed in game reaches every plugin (#4499)", () => {
	const readers = [...plugins()].filter(
		([name, source]) => name !== "titan-api" && READS.test(source)
	);

	test("each plugin that reads settings listens, or reads them each time", () => {
		expect(readers.length).toBeGreaterThan(20);
		const deaf = readers
			.filter(([, source]) => {
				const handler = LISTENER.exec(source)?.[1];
				// Without a check of the section it reads everything again.
				return !(
					handler &&
					(handler.includes('"settings"') || !handler.includes("StrEqual("))
				);
			})
			.map(([name]) => name)
			.sort();
		expect(deaf).toEqual(READ_EACH_TIME);
	});

	test("those that read them each time keep no copy", () => {
		for (const [name, source] of readers) {
			if (READ_EACH_TIME.includes(name)) {
				expect(KEEPS.test(source), name).toBe(false);
			}
		}
	});

	test("titan-api tells a change, whoever makes it", () => {
		const settings = read("titan-api/settings.sp");
		const writes = settings.split("Players_SetFlatSetting(client, key, ");
		expect(writes).toHaveLength(3); // one for numbers, one for texts
		expect(settings).toContain("RequestFrame(Frame_TellSettings, userid)");
	});

	test("the answer of !effects says what stays", () => {
		expect(read("titan-cosmetics/effects.sp")).toContain(
			"Unusual hats and weapons stay"
		);
	});
});
