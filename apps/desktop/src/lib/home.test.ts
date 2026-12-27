import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { BOTTOM, TOP } from "../../../web/src/components/landing/scenes";
import {
	bestServer,
	diskShares,
	fillOf,
	HALLOWEEN_SCENE,
	HERO_SCENE,
	heroScene,
	isJoinable,
	quietServers,
	topServers,
} from "./home";
import type { FavoriteServer, Server } from "./types";

function server(
	id: string,
	players: number,
	{ connecting = 0, live = true, locked = false, reserved = 0, slots = 24 } = {}
): Server {
	return {
		address: `10.0.0.${id.length}:27015`,
		alias: `${id}.titan.tf`,
		countryId: "sg",
		featured: false,
		host: "Azure",
		id,
		live,
		region: "sea",
		regionName: "Southeast Asia",
		serverId: id,
		state: live
			? {
					bots: 0,
					connecting,
					hostname: `titan.tf ${id}`,
					locked,
					map: "mvm_bigrock",
					mapName: "Big Rock",
					players,
					reserved,
					slots,
					status: "online",
				}
			: null,
		tags: [],
	};
}

const fav = (id: string): FavoriteServer =>
	({ address: `${id}.titan.tf`, name: id, serverId: id }) as FavoriteServer;

describe("servers", () => {
	const list = [
		server("quiet", 2),
		server("busy", 20),
		server("full", 24),
		server("locked", 22, { locked: true }),
		server("down", 0, { live: false }),
		server("mine", 5),
	];

	test("only live, unlocked servers with a free seat are joinable", () => {
		expect(list.filter(isJoinable).map((s) => s.id)).toEqual([
			"quiet",
			"busy",
			"mine",
		]);
	});

	test("the list puts favourites first, then the busiest, and skips the offline", () => {
		expect(topServers(list, [fav("mine")], 4).map((s) => s.id)).toEqual([
			"mine",
			"full",
			"locked",
			"busy",
		]);
	});

	test("the best server is the busiest one that can be joined", () => {
		expect(bestServer(list, [], false)?.id).toBe("busy");
		expect(bestServer([server("full", 24)], [], true)).toBeNull();
	});

	test("a favourite wins a tie", () => {
		const tie = [server("a", 8), server("b", 8)];
		expect(bestServer(tie, [], false)?.id).toBe("a");
		expect(bestServer(tie, [fav("b")], false)?.id).toBe("b");
	});

	test("a server with only Titan+ seats left comes after the open ones", () => {
		const mvm = { reserved: 1, slots: 10 };
		const kept = server("kept", 9, mvm);
		const open = server("open", 3, mvm);
		const eight = server("eight", 8, mvm);
		expect(bestServer([kept, open], [fav("kept")], true)?.id).toBe("open");
		expect(bestServer([eight, open], [], false)?.id).toBe("eight");
		// Nothing else is left: only Titan+ members still get in there.
		expect(bestServer([kept], [], true)?.id).toBe("kept");
		expect(bestServer([kept], [], false)).toBeNull();
	});

	test("players who are still loading hold their seats", () => {
		const loading = server("loading", 8, { connecting: 2, slots: 10 });
		const open = server("open", 3, { slots: 10 });
		expect(isJoinable(loading)).toBe(false);
		expect(bestServer([loading, open], [], false)?.id).toBe("open");
		// The last seat for everybody is being taken.
		const last = { connecting: 1, reserved: 1, slots: 10 };
		const taken = server("last", 8, last);
		expect(bestServer([taken, open], [], false)?.id).toBe("open");
	});
});

describe("header pictures", () => {
	test("every picture of the list is in the website's files", () => {
		const dir = join(import.meta.dir, "../../../web/public/landing/scenes");
		const scenes = [...TOP, ...BOTTOM];
		expect(scenes.length).toBeGreaterThan(1);
		for (const scene of scenes) {
			expect(existsSync(join(dir, `${scene.file}.webp`))).toBe(true);
			expect(scene.alt.length).toBeGreaterThan(0);
		}
	});

	test("the header shows the hand-picked group shot", () => {
		const scenes = [...TOP, ...BOTTOM];
		const may = new Date(2027, 4, 1);
		expect(heroScene(scenes, may)?.file).toBe(HERO_SCENE);
		expect(heroScene([{ file: "other" }])?.file).toBe("other");
		expect(heroScene([])).toBeNull();
	});

	test("October opens on Titan's Halloween scene", () => {
		const scenes = [...TOP, ...BOTTOM];
		const on = (month: number, day: number) =>
			heroScene(scenes, new Date(2027, month, day))?.file;
		expect(on(8, 30)).toBe(HERO_SCENE);
		expect(on(9, 1)).toBe(HALLOWEEN_SCENE);
		expect(on(9, 31)).toBe(HALLOWEEN_SCENE);
		expect(on(10, 1)).toBe(HERO_SCENE);
	});
});

describe("downloads card", () => {
	test("the disk bar splits installed bytes by pack, biggest first", () => {
		const shares = diskShares([
			{ key: "core", local: { size: 300 }, name: "Titan Core" },
			{ key: "maps-cp", local: null, name: "CP maps" },
			{ key: "mode-mvm", local: { size: 100 }, name: "MvM" },
			{ key: "empty", local: { size: 0 }, name: "Empty" },
		]);
		expect(shares.map((s) => [s.key, s.part])).toEqual([
			["core", 0.75],
			["mode-mvm", 0.25],
		]);
		expect(diskShares([])).toEqual([]);
	});

	test("the players bar stays between empty and full", () => {
		expect(fillOf(4, 24)).toBeCloseTo(1 / 6);
		expect(fillOf(30, 24)).toBe(1);
		expect(fillOf(3, 0)).toBe(0);
	});
});

describe("which servers are worth waiting on (#1922)", () => {
	const at = (
		id: string,
		players: number,
		map = "koth_harvest_final",
		more = {}
	): Server => {
		const made = server(id, players, more);
		return {
			...made,
			address: `${id}.example:27015`,
			state: made.state && { ...made.state, map },
		};
	};
	const idsOf = (list: readonly Server[], playingOn?: string | null) =>
		quietServers(list, playingOn).map((s) => s.serverId);

	test("empty and nearly empty ones", () => {
		expect(idsOf([at("empty", 0), at("few", 4), at("going", 5)])).toEqual([
			"empty",
			"few",
		]);
	});

	test("Mann vs. Machine gets going with three", () => {
		const map = "mvm_bigrock";
		expect(idsOf([at("two", 2, map), at("three", 3, map)])).toEqual(["two"]);
	});

	test("not one that is off, has a password or is full", () => {
		expect(
			idsOf([
				at("off", 0, undefined, { live: false }),
				at("locked", 0, undefined, { locked: true }),
				at("full", 2, undefined, { slots: 2 }),
			])
		).toEqual([]);
	});

	test("not the one being played on", () => {
		const list = [at("here", 1), at("there", 1)];
		expect(idsOf(list, "HERE.example:27015")).toEqual(["there"]);
		expect(idsOf(list, "elsewhere.example:27015")).toEqual(["here", "there"]);
		expect(idsOf(list, null)).toEqual(["here", "there"]);
	});
});
