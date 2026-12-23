import { describe, expect, test } from "bun:test";

import type { ContentCollection } from "./collection-types";
import {
	collectionFigures,
	collectionInside,
	collectionItem,
	collectionOf,
	collectionState,
	collectionViews,
	getLabel,
	matchesCollection,
	type Now,
	partsToGet,
	removalOf,
	removalText,
	sectionWith,
	suggestionFor,
} from "./collections";
import { groupPacks } from "./pack-sections";
import type { PackView, ProgressEvent } from "./types";

const MB = 1024 * 1024;

const pack = (
	key: string,
	status: PackView["status"] = "not_installed",
	megabytes = 100
): PackView => ({
	busy: false,
	description: `About ${key}`,
	folder: null,
	key,
	local:
		status === "not_installed"
			? null
			: {
					fileCount: 10,
					installedAt: 0,
					size: megabytes * MB,
					treeHash: "a",
					version: "1",
				},
	name: `Pack ${key}`,
	remote: {
		description: "",
		fileCount: 10,
		key,
		name: key,
		publishedAt: "2026-12-20T00:00:00.000Z",
		target: "tf",
		totalSize: megabytes * MB,
		treeHash: "b",
		version: "2",
	},
	status,
	target: "tf",
});

const SLENDER: ContentCollection = {
	description: "Bosses and maps",
	key: "slender-fortress",
	name: "Slender Fortress",
	parts: [
		{ key: "mode-sf2", kind: "assets" },
		{ key: "maps-slender", kind: "maps" },
	],
};
const MVM: ContentCollection = {
	description: "Robots",
	key: "mvm",
	name: "Mann vs Machine",
	parts: [
		{ key: "mode-mvm", kind: "assets" },
		{ key: "maps-mvm", kind: "maps" },
		{ key: "maps-ma", kind: "maps" },
	],
};
/** Shares the Slender Fortress maps. */
const HORROR: ContentCollection = {
	description: "Scary maps",
	key: "horror",
	name: "Horror",
	parts: [
		{ key: "maps-slender", kind: "maps" },
		{ key: "maps-horror", kind: "maps" },
	],
};

const viewOf = (collection: ContentCollection, packs: PackView[]) => {
	const [view] = collectionViews([collection], packs);
	if (!view) {
		throw new Error("no collection");
	}
	return view;
};

const idle: Now = { progress: {}, queued: [], running: () => false };

const event = (
	key: string,
	patch: Partial<ProgressEvent> = {}
): ProgressEvent => ({
	bytesDone: 50,
	bytesPerSec: 0,
	bytesTotal: 100,
	filesDone: 0,
	filesTotal: 10,
	key,
	message: null,
	phase: "downloading",
	...patch,
});

describe("which collections show", () => {
	test("one needs two packs that are listed", () => {
		const packs = [pack("mode-sf2"), pack("mode-mvm"), pack("maps-ma")];
		const views = collectionViews([SLENDER, MVM], packs);
		expect(views.map((v) => v.key)).toEqual(["mvm"]);
		expect(views[0]?.parts.map((p) => p.pack.key)).toEqual([
			"mode-mvm",
			"maps-ma",
		]);
	});

	test("its page has its own address", () => {
		expect(collectionOf(collectionItem("mvm"))).toBe("mvm");
		expect(collectionOf("mode-mvm")).toBeNull();
	});

	test("its parts are under Game modes, other maps stay under Maps", () => {
		const packs = [pack("maps-ma"), pack("mode-mvm"), pack("maps-cp")];
		const views = collectionViews([MVM], packs);
		const sections = groupPacks(packs, sectionWith(views));
		expect(sections.map((s) => [s.id, s.packs.map((p) => p.key)])).toEqual([
			["modes", ["maps-ma", "mode-mvm"]],
			["maps", ["maps-cp"]],
		]);
	});

	test("is found by its own words and by those of a part", () => {
		const view = viewOf(MVM, [pack("mode-mvm"), pack("maps-ma")]);
		expect(matchesCollection(view, "machine")).toBe(true);
		expect(matchesCollection(view, "maps-ma")).toBe(true);
		expect(matchesCollection(view, "surf")).toBe(false);
	});
});

describe("a collection's card", () => {
	const packs = (
		a: PackView["status"],
		b: PackView["status"],
		c: PackView["status"]
	) => [pack("mode-mvm", a), pack("maps-mvm", b), pack("maps-ma", c, 300)];

	test("says what is inside, how many parts and how much", () => {
		const view = viewOf(
			MVM,
			packs("not_installed", "not_installed", "not_installed")
		);
		expect(collectionFigures(view)).toBe("Collection · 3 parts · 500 MB");
		expect(collectionInside(view)).toBe(
			"Inside: Pack mode-mvm, Pack maps-mvm, Pack maps-ma"
		);
		expect(collectionState(view, idle).label).toBe("");
		expect(getLabel(view)).toBe("Install");
	});

	test("partly installed: gets only the missing part", () => {
		const view = viewOf(MVM, packs("installed", "not_installed", "installed"));
		expect(collectionState(view, idle)).toEqual({
			kind: "none",
			label: "2 of 3 installed",
			percent: null,
		});
		expect(getLabel(view)).toBe("Get the rest");
		expect(partsToGet(view).map((p) => p.pack.key)).toEqual(["maps-mvm"]);
	});

	test("installed, and with an update for one part", () => {
		const done = viewOf(MVM, packs("installed", "installed", "installed"));
		expect(collectionState(done, idle).kind).toBe("installed");
		expect(partsToGet(done)).toEqual([]);
		const old = viewOf(MVM, packs("installed", "outdated", "installed"));
		expect(collectionState(old, idle).kind).toBe("update");
		expect(getLabel(old)).toBe("Update");
		expect(partsToGet(old).map((p) => p.pack.key)).toEqual(["maps-mvm"]);
	});

	test("counts installed parts as done while another one downloads", () => {
		const view = viewOf(MVM, packs("installed", "installed", "not_installed"));
		const now: Now = {
			progress: { "maps-ma": event("maps-ma") },
			queued: [],
			running: (p) => p.key === "maps-ma",
		};
		// 200 MB there and half of 300 MB.
		expect(collectionState(view, now)).toEqual({
			kind: "running",
			label: "Installing",
			percent: 70,
		});
	});

	test("waits, fails and checks", () => {
		const view = viewOf(MVM, packs("installed", "installed", "not_installed"));
		expect(collectionState(view, { ...idle, queued: ["maps-ma"] }).kind).toBe(
			"waiting"
		);
		const failed = { "maps-ma": event("maps-ma", { phase: "failed" }) };
		expect(collectionState(view, { ...idle, progress: failed }).kind).toBe(
			"failed"
		);
		const checking: Now = {
			progress: { "mode-mvm": event("mode-mvm", { phase: "verifying" }) },
			queued: [],
			running: (p) => p.key === "mode-mvm",
		};
		expect(collectionState(view, checking).label).toBe("Checking");
	});
});

describe("removing a collection", () => {
	const packs = (horror: PackView["status"]) => [
		pack("mode-sf2", "installed"),
		pack("maps-slender", "installed"),
		pack("maps-horror", horror),
	];

	test("keeps a part that another installed collection uses, and says so", () => {
		const views = collectionViews([SLENDER, HORROR], packs("installed"));
		const removal = removalOf(viewOf(SLENDER, packs("installed")), views);
		expect(removal.remove.map((p) => p.key)).toEqual(["mode-sf2"]);
		expect(removalText(removal)).toBe(
			"Removes Pack mode-sf2 (100 MB). Pack maps-slender stays: Horror uses it too."
		);
	});

	test("a collection that is only partly there keeps nothing", () => {
		const views = collectionViews([SLENDER, HORROR], packs("not_installed"));
		const removal = removalOf(viewOf(SLENDER, packs("not_installed")), views);
		expect(removal.keep).toEqual([]);
		expect(removal.remove.map((p) => p.key)).toEqual([
			"mode-sf2",
			"maps-slender",
		]);
	});

	test("leaves parts alone that are not installed", () => {
		const view = viewOf(SLENDER, [
			pack("mode-sf2"),
			pack("maps-slender", "installed"),
		]);
		expect(removalOf(view, [view]).remove.map((p) => p.key)).toEqual([
			"maps-slender",
		]);
	});
});

describe("the suggestion", () => {
	const now = { queued: [], seen: [], tf2Found: true };
	const views = (a: PackView["status"], b: PackView["status"]) =>
		collectionViews([SLENDER], [pack("mode-sf2", a), pack("maps-slender", b)]);

	test("offers the models and sounds to someone with only the maps", () => {
		expect(
			suggestionFor(views("not_installed", "installed"), now)
		).toMatchObject({
			key: "slender-fortress",
			keys: ["mode-sf2"],
			name: "Slender Fortress",
			size: 100 * MB,
			text: "You have the maps. Get the models and sounds too?",
		});
	});

	test("offers the maps to someone with only the models and sounds", () => {
		const found = suggestionFor(views("installed", "not_installed"), now);
		expect(found?.keys).toEqual(["maps-slender"]);
		expect(found?.text).toBe(
			"You have the models and sounds. Get the maps too?"
		);
	});

	test("nothing when it was suggested, runs, is complete or can't install", () => {
		const maps = views("not_installed", "installed");
		expect(
			suggestionFor(maps, { ...now, seen: ["slender-fortress"] })
		).toBeNull();
		expect(suggestionFor(maps, { ...now, queued: ["mode-sf2"] })).toBeNull();
		expect(suggestionFor(maps, { ...now, tf2Found: false })).toBeNull();
		expect(suggestionFor(views("installed", "installed"), now)).toBeNull();
		expect(
			suggestionFor(views("not_installed", "not_installed"), now)
		).toBeNull();
		expect(suggestionFor(views("not_installed", "disabled"), now)).toBeNull();
	});
});
