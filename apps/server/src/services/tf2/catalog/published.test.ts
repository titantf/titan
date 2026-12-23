// This replica's copy of the published item data (published.ts), without a
// database.
import { describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";

import type { Tf2JsonSource } from "./json-source";
import {
	createPublishedData,
	PUBLISHED_TTL_MS,
	publishedFirst,
} from "./published";
import type { PublishedVersion } from "./store";

const FILE = "taunts.json";

function versionOf(version: string, sha256: string): PublishedVersion {
	return {
		build: 1,
		files: new Map([[FILE, { count: 1, name: FILE, sha256 }]]),
		kept: {},
		publishedAt: new Date(),
		version,
		versions: [version],
	};
}

interface StoreState {
	asked: number;
	at: number;
	current: PublishedVersion | null;
	down: boolean;
	read: number;
}

/** A store in memory whose clock and state the test moves. */
function setUp(first: PublishedVersion | null) {
	const state: StoreState = {
		asked: 0,
		at: 0,
		current: first,
		down: false,
		read: 0,
	};
	const data = createPublishedData({
		connected: () => true,
		now: () => state.at,
		readCurrent: () => {
			state.asked += 1;
			return state.down
				? Promise.reject(new Error("down"))
				: Promise.resolve(state.current);
		},
		readFile: (version) => {
			state.read += 1;
			return state.down
				? Promise.reject(new Error("down"))
				: Promise.resolve(gzipSync(JSON.stringify({ version })));
		},
	});
	return { data, state };
}

const later = (state: { at: number }) => {
	state.at += PUBLISHED_TTL_MS + 1;
};

describe("published item data on one replica", () => {
	test("is read and parsed once, and again only when it changes", async () => {
		const { data, state } = setUp(versionOf("a", "1"));
		const first = await data.json(FILE);
		expect(first?.value).toEqual({ version: "a" });
		later(state);
		expect((await data.json(FILE))?.value).toBe(first?.value);
		expect([state.asked, state.read]).toEqual([2, 1]);

		// A new version with the same content keeps the parsed value too.
		state.current = versionOf("b", "1");
		later(state);
		expect((await data.json(FILE))?.value).toBe(first?.value);
		state.current = versionOf("c", "2");
		later(state);
		expect((await data.json(FILE))?.value).toEqual({ version: "c" });
	});

	test("the last known data is served while the database is away", async () => {
		const { data, state } = setUp(versionOf("a", "1"));
		await data.json(FILE);
		state.down = true;
		later(state);
		expect((await data.json(FILE))?.value).toEqual({ version: "a" });
	});

	test("a new file that cannot be read leaves the old one served", async () => {
		const { data, state } = setUp(versionOf("a", "1"));
		await data.json(FILE);
		state.current = versionOf("b", "2");
		later(state);
		await data.current();
		state.down = true;
		expect((await data.json(FILE))?.value).toEqual({ version: "a" });
	});

	test("before the first publish the other source is read", async () => {
		const { data, state } = setUp(null);
		const fallback: Tf2JsonSource = {
			configured: true,
			load: (name) => Promise.resolve(`from the folder: ${name}`),
		};
		const source = publishedFirst(data, fallback);
		expect(await source.load(FILE)).toBe(`from the folder: ${FILE}`);
		state.current = versionOf("a", "1");
		later(state);
		expect(await source.load(FILE)).toEqual({ version: "a" });
		expect(await source.load("other.json")).toBe("from the folder: other.json");
	});
});
