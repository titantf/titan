// TF2Ware on Multi-Mod (titantf/titan#7047): it is near the top of the map vote, in three of four
// votes, and "nominate tf2ware" finds it. The search itself runs in a real server:
// tests/test-umc-search.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	parseUmc,
	type UmcOption,
} from "../../packages/contracts/src/umc-file";

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const TF2WARE = "workshop_3413262999";

const option = (options: readonly UmcOption[], key: string) =>
	options.find((entry) => entry.key === key)?.value;
const groups = parseUmc(read("custom/hub/umc_mapcycle.txt"))
	.categories.filter(({ off }) => !off)
	.map((group) => ({ ...group, maps: group.maps.filter(({ off }) => !off) }));

describe("TF2Ware in the Multi-Mod map list", () => {
	test("its group is the first one the vote takes a map from", () => {
		const voted = groups.filter(
			({ maps, options }) =>
				maps.length > 0 && option(options, "maps_invote") !== "0"
		);
		expect(voted[0]?.name).toBe("WarioWare");
	});

	test("it is in three of four votes", () => {
		const maps = groups.find(({ name }) => name === "WarioWare")?.maps ?? [];
		const weights = maps.map(({ map, options }) => ({
			map,
			weight: Number(option(options, "weight") ?? 1),
		}));
		const all = weights.reduce((sum, { weight }) => sum + weight, 0);
		const own = weights.find(({ map }) => map === TF2WARE)?.weight ?? 0;
		expect(own / all).toBeGreaterThanOrEqual(0.75);
	});

	test('"tf2ware" is a part of no other map\'s name', () => {
		const hits = groups.flatMap(({ maps }) =>
			maps.filter(({ map, options }) =>
				`${map} ${option(options, "display") ?? ""}`.includes("tf2ware")
			)
		);
		expect([...new Set(hits.map(({ map }) => map))]).toEqual([TF2WARE]);
	});
});

describe("nominating by a part of a name", () => {
	test("the command and the chat word both search", () => {
		const nominate = read("server/plugins/umc/umc-nominate.sp");
		expect(nominate).toContain("SearchMap(client, arg, false);");
		expect(nominate).toContain("SearchMap(client, arg, true);");
		expect(nominate).toContain('FakeClientCommand(client, "sm_nominate %s"');
	});

	test("titan-mapfetch downloads nothing for a part of a listed name", () => {
		const fetch = read("server/plugins/titan-mapfetch.sp");
		const listen = fetch.slice(fetch.indexOf("public Action Listen_Nominate("));
		const part = listen.indexOf("PartOfListed(maps[0])");
		expect(part).toBeGreaterThan(-1);
		expect(part).toBeLessThan(listen.indexOf("Hold("));
	});
});
