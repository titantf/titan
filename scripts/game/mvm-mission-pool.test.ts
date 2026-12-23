// Mission pools on the game servers (titantf/titan#1488): a mission staff
// switched off is out of the random pick, the menu and votes, and nothing
// changes in the middle of a map. Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game",
	"tf",
	"addons",
	"sourcemod",
	"scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");
const main = read("titan-mvm.sp");
const mission = read("titan-mvm/mission.sp");
const pool = read("titan-mvm/mission-pool.sp");
const list = read("titan-mvm/mission-pool-list.sp");
const files = read("titan-mvm/mission-pool-files.sp");
const catalog = read("titan-mvm/catalog.sp");
const vote = read("titan-mvm/vote.sp");

const FUNCTION_RE = /^(static )?(?:void|bool|int) (Pool(?:Files)?_\w+)\(/gm;

/** The body of the function whose head is `head`, up to its closing brace. */
function body(source: string, head: string) {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThanOrEqual(0);
	return source.slice(start, source.indexOf("\n}\n", start));
}

/** Names of the functions a file keeps to itself. */
const ownFunctions = (source: string) =>
	[...source.matchAll(FUNCTION_RE)]
		.filter((match) => match[1])
		.map((match) => match[2] as string);

describe("mission pools in titan-mvm (#1488)", () => {
	test("a new list comes into use at the map start, before the mission is picked", () => {
		const start = body(main, "public void OnMapStart()");
		const applied = start.indexOf("Pool_OnMapStart();");
		expect(applied).toBeGreaterThan(0);
		expect(applied).toBeLessThan(start.indexOf("Mission_LoadRandom();"));
		expect(applied).toBeLessThan(start.indexOf("MissionFiles_OnMapStart();"));
		// The answer of the website only stores the list.
		const answer = body(list, "public void Pool_OnList(");
		expect(answer).not.toContain("Pool_Read(");
		expect(answer).not.toContain("Mission_GenerateMapData(");
		expect(answer).not.toContain("PoolFiles_Install(");
	});

	test("the missions of a map leave out the ones that are off", () => {
		const add = body(mission, "bool Mission_AddPopfile(");
		expect(add).toContain("if (Mission_Pulled(popfile))");
		expect(add).toContain("Pool_Take(popfile, map)");
		expect(body(mission, "void Mission_LoadRandom()")).toContain(
			"Pool_Pick(list)"
		);
		expect(body(catalog, "ArrayList Catalog_Get()")).toContain(
			"Mission_CurrentPopfiles()"
		);
		expect(body(vote, "Action Vote_OnCallVote(")).toContain(
			"if (Pool_IsOff(full) || Pool_IsOff(details))"
		);
	});

	test("no list or an empty one plays every installed mission", () => {
		expect(body(pool, "bool Pool_Take(")).toContain(
			"if (g_hPoolMissions.Length == 0)\n\t{\n\t\treturn true;"
		);
	});

	test("a static function is called only in its own file", () => {
		const sources = { files, list, pool };
		for (const [name, source] of Object.entries(sources)) {
			const others = [main, mission, catalog, vote];
			for (const [other, text] of Object.entries(sources)) {
				if (other !== name) {
					others.push(text);
				}
			}
			for (const own of ownFunctions(source)) {
				for (const text of others) {
					expect(text).not.toContain(`${own}(`);
				}
			}
		}
	});

	test("titan-server no longer writes a list that nobody reads", () => {
		const server = read("titan-server/mappool.sp");
		expect(server).not.toContain("titan_missions_off");
		expect(server).not.toContain("offMissions");
	});
});
