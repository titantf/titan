// What the Play page loads for the tiles of an empty list: the same tiles from
// a hundredth of the pick list. And both lists of what can be played are the
// same for everybody, so caches may keep them.
import { describe, expect, test } from "bun:test";
import {
	type InterestedTarget,
	interestedKey,
	PICK_KINDS,
	PICK_TILES,
	type PickKind,
	type PickTarget,
	type PickTargets,
} from "@hype/contracts/interested";

import { call, makeUser } from "../market/testing/posts-http";

const { answer, makeMvmServer, makeServer, setupInterested } = await import(
	"./testing/interested-http"
);
const { tilesOf, tipsOf } = await import(
	"../../services/servers/interested/targets"
);

setupInterested();

const TARGETS = "/servers/interested/targets";
const TILES = `${TARGETS}?for=tiles`;

/** How many of each kind the live list had on 29 December 2026. */
const LIVE: Record<PickKind, number> = {
	contract: 51,
	map: 908,
	mission: 1383,
	mode: 4,
	record: 95,
};

function targetOf(kind: PickKind, n: number): InterestedTarget {
	const map = `mvm_some_map_${n}`;
	const mission = `${map}_adv_some_mission`;
	switch (kind) {
		case "mode":
			return { kind, playlist: `playlist-${n}` };
		case "map":
			return { kind, map };
		case "contract":
			return { contractId: n.toString(16).padStart(24, "0"), kind };
		default:
			return { kind, map, mission };
	}
}

function liveSized(): PickTargets {
	const items = PICK_KINDS.flatMap((kind) =>
		Array.from(
			{ length: LIVE[kind] },
			(_, n): PickTarget => ({
				key: interestedKey(targetOf(kind, n)),
				kind,
				map: `mvm_some_map_${n}`,
				note: kind === "mode" ? "" : `Some Map ${n}`,
				title: `Some name of a ${kind} ${n}`,
			})
		)
	);
	return { items, tips: tipsOf(items, new Date("2026-12-29T12:00:00Z")) };
}

/** What the page shows (want-tiles.tsx): the tips, or the first of a kind. */
const shown = ({ items, tips }: PickTargets, kind: PickKind | null) =>
	kind
		? items.filter((item) => item.kind === kind).slice(0, PICK_TILES)
		: tips.flatMap((key) => items.find((item) => item.key === key) ?? []);

function expectSameTiles(few: PickTargets, all: PickTargets) {
	for (const kind of [null, ...PICK_KINDS]) {
		expect(shown(few, kind)).toEqual(shown(all, kind));
	}
}

const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

describe("the tiles of an empty list", () => {
	test("take a few of 2,441 items and under a fiftieth of the bytes", () => {
		const all = liveSized();
		const few = tilesOf(all);
		expect(all.items).toHaveLength(2441);
		// Four playlists, five of each other kind, and the tips not among them.
		expect(few.items.length).toBeLessThanOrEqual(4 + 4 * PICK_TILES + 2);
		expect(bytesOf(few) * 50).toBeLessThan(bytesOf(all));
		expectSameTiles(few, all);
	});

	test("nothing to pick, no tiles", () => {
		expect(tilesOf({ items: [], tips: [] })).toEqual({ items: [], tips: [] });
	});

	test("are the same over HTTP, and the picker still gets everything", async () => {
		await makeServer();
		await makeMvmServer();
		const all = await answer<PickTargets>(await call("GET", TARGETS));
		const few = await answer<PickTargets>(await call("GET", TILES));
		const missions = all.items.filter(({ kind }) => kind === "mission");
		expect(missions.length).toBeGreaterThan(PICK_TILES);
		expect(few.items.length).toBeLessThan(all.items.length);
		expect(few.tips).toEqual(all.tips);
		expectSameTiles(few, all);
	});

	test("an unknown use is refused, and nobody keeps the refusal", async () => {
		const res = await call("GET", `${TARGETS}?for=else`);
		expect(res.status).toBe(400);
		expect(res.headers.get("cache-control")).toContain("no-store");
	});
});

describe("what can be played is the same for everybody", () => {
	for (const [path, policy] of [
		[TARGETS, "public, max-age=30, stale-while-revalidate=60"],
		[TILES, "public, max-age=30, stale-while-revalidate=60"],
		[
			"/servers/challenge/targets",
			"public, max-age=60, stale-while-revalidate=240",
		],
	] as const) {
		test(`${path} may be kept by a cache`, async () => {
			await makeServer();
			await makeMvmServer();
			const user = await makeUser();
			const out = await call("GET", path);
			const own = await call("GET", path, { user });
			expect(out.status).toBe(200);
			expect(out.headers.get("cache-control")).toBe(policy);
			expect(own.headers.get("cache-control")).toBe(policy);
			expect(await own.text()).toBe(await out.text());
		});
	}

	test("who wants to play what is kept by nobody", async () => {
		const res = await call("GET", "/servers/interested/list");
		expect(res.headers.get("cache-control")).toBe("no-store");
	});
});
