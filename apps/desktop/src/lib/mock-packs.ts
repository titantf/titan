// Browser mock of the content packs (src-tauri/src/content/), split out of
// mock.ts. Scenarios:
// - `split-pack`: the waiting Titan Core update drops files that a new, not
//   yet installed pack now holds;
// - `catalog`: every live pack, instead of the three short examples;
// - `collections`: the catalog with Mann vs Machine partly installed, Freak
//   Fortress installed and Slender Fortress not (mock-collections.ts);
// - `collection-maps`: the same, with only the maps of Slender Fortress;
// - `pictures`: the We Are Titan pack, which goes to the Pictures folder.
// The HUDs and mods of mock-mods.ts are always there, like in the launcher.
import { catalogPacks } from "./mock-catalog";
import { collectionPacks, hasCollections } from "./mock-collections";
import { modPacks } from "./mock-mods";
import type { Events, InstallReport, PackTarget, PackView } from "./types";

const MB = 1024 * 1024;
const NOW = Math.floor(Date.now() / 1000);
const SPLIT_KEY = "mode-ff2";

const remote = (
	key: string,
	name: string,
	description: string,
	version: string,
	totalSize: number,
	fileCount: number,
	target: PackTarget = "tf"
) => ({
	description,
	fileCount,
	key,
	name,
	publishedAt: "2026-10-20T12:00:00.000Z",
	target,
	totalSize,
	treeHash: `${key}-${version}`,
	version,
});

const createPacks = (): PackView[] => [
	{
		busy: false,
		description: "Materials, models and sounds used on every Titan server.",
		folder: null,
		key: "core",
		local: {
			fileCount: 812,
			installedAt: NOW - 86_400 * 9,
			size: 241 * MB,
			treeHash: "old",
			version: "2026.10.11-91ab33e0",
		},
		name: "Titan Core",
		remote: remote(
			"core",
			"Titan Core",
			"Materials, models and sounds used on every Titan server.",
			"2026.10.20-3fd0a1c2",
			248 * MB,
			827
		),
		status: "outdated",
		target: "tf",
	},
	{
		busy: false,
		description: "Custom maps played on Titan servers.",
		folder: null,
		key: "maps",
		local: null,
		name: "Titan Maps",
		remote: remote(
			"maps",
			"Titan Maps",
			"Custom maps played on Titan servers.",
			"2026.10.18-77c2d9b4",
			1.31 * 1024 * MB,
			46
		),
		status: "not_installed",
		target: "tf",
	},
	{
		busy: false,
		description: "Mann vs. Machine robots, missions and upgrades.",
		folder: null,
		key: "mode-mvm",
		local: {
			fileCount: 120,
			installedAt: NOW - 3600 * 5,
			size: 88 * MB,
			treeHash: "mvm-2026.10.19-0c1d2e3f",
			version: "2026.10.19-0c1d2e3f",
		},
		name: "Titan MvM",
		remote: remote(
			"mode-mvm",
			"Titan MvM",
			"Mann vs. Machine robots, missions and upgrades.",
			"2026.10.19-0c1d2e3f",
			88 * MB,
			120
		),
		status: "installed",
		target: "tf",
	},
];

const splitPack = (): PackView => ({
	busy: false,
	description: "Bosses, music and models for Freak Fortress.",
	folder: null,
	key: SPLIT_KEY,
	local: null,
	name: "Freak Fortress",
	remote: remote(
		SPLIT_KEY,
		"Freak Fortress",
		"Bosses, music and models for Freak Fortress.",
		"2026.12.16-5e0b7d1a",
		112 * MB,
		331
	),
	status: "not_installed",
	target: "tf",
});

const WE_ARE_TITAN = "We Are Titan";
const WE_ARE_TITAN_ABOUT =
	"Pictures from the Titan community, saved to your Pictures folder.";

const picturesPack = (): PackView => ({
	busy: false,
	description: WE_ARE_TITAN_ABOUT,
	folder: `/home/player/Pictures/${WE_ARE_TITAN}`,
	key: "weare-titan",
	local: null,
	name: WE_ARE_TITAN,
	remote: remote(
		"weare-titan",
		WE_ARE_TITAN,
		WE_ARE_TITAN_ABOUT,
		"2026.12.16-a41c07e2",
		1.7 * 1024 * MB,
		4271,
		"pictures"
	),
	status: "not_installed",
	target: "pictures",
});

/** `nothing-installed`: a new player's PC, with every pack still to get. */
const notInstalled = (pack: PackView): PackView => ({
	...pack,
	local: null,
	status: "not_installed",
});

function basePacks(scenarios: ReadonlySet<string>): PackView[] {
	if (hasCollections(scenarios)) {
		return collectionPacks(scenarios);
	}
	return scenarios.has("catalog") ? catalogPacks() : createPacks();
}

export function createMockPacks(scenarios: ReadonlySet<string>): PackView[] {
	const packs = [
		...basePacks(scenarios),
		...(scenarios.has("split-pack") ? [splitPack()] : []),
		...(scenarios.has("pictures") ? [picturesPack()] : []),
		...modPacks(scenarios),
	];
	return scenarios.has("nothing-installed") ? packs.map(notInstalled) : packs;
}

/** Like Rust: only Pictures packs install without TF2. */
export const needsTf2 = (packs: PackView[], key: string) =>
	packs.find((p) => p.key === key)?.target !== "pictures";

/** `content/moved.rs`: the new pack is installed from the files on disk. */
export async function moveSplitPack(
	packs: PackView[],
	emit: (
		event: "content://progress",
		payload: Events["content://progress"]
	) => void
): Promise<InstallReport["moved"]> {
	const pack = packs.find((p) => p.key === SPLIT_KEY && !p.local);
	if (!pack?.remote) {
		return [];
	}
	const { fileCount, totalSize, treeHash, version } = pack.remote;
	const progress = (phase: "done" | "staging", filesDone: number) =>
		emit("content://progress", {
			bytesDone: 0,
			bytesPerSec: 0,
			bytesTotal: 0,
			filesDone,
			filesTotal: fileCount,
			key: pack.key,
			message: null,
			phase,
		});
	for (let step = 0; step <= 10; step += 1) {
		progress("staging", Math.round((fileCount * step) / 10));
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	pack.status = "installed";
	pack.local = {
		fileCount,
		installedAt: NOW,
		size: totalSize,
		treeHash,
		version,
	};
	progress("done", fileCount);
	return [{ key: pack.key, name: pack.name }];
}
