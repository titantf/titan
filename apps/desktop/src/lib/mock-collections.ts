// Browser mock of the collections (`?mock=collections`, #1542): the live
// catalog with one collection installed, one partly and one not at all.
// `collection-maps` has only the maps of Slender Fortress, so Downloads
// suggests the other part.
import type { ContentCollection } from "./collection-types";
import { type CatalogEntry, catalogPacks } from "./mock-catalog";
import type { PackView } from "./types";

const COLLECTIONS: ContentCollection[] = [
	{
		description:
			"Everything for Titan's Mann vs Machine servers: the mission models and sounds, and all the maps.",
		key: "mvm",
		name: "Mann vs Machine",
		parts: [
			{ key: "mode-mvm", kind: "assets" },
			{ key: "maps-mvm", kind: "maps" },
			{ key: "maps-ma", kind: "maps" },
		],
	},
	{
		description:
			"Everything for the Slender Fortress servers: the bosses with their models and sounds, and the maps they are played on.",
		key: "slender-fortress",
		name: "Slender Fortress",
		parts: [
			{ key: "mode-sf2", kind: "assets" },
			{ key: "maps-slender", kind: "maps" },
		],
	},
	{
		description:
			"Everything for the Freak Fortress servers: the bosses with their models and music, and the maps they are played on.",
		key: "freak-fortress",
		name: "Freak Fortress",
		parts: [
			{ key: "mode-ff2", kind: "assets" },
			{ key: "mode-vsh", kind: "maps" },
		],
	},
];

const SLENDER: CatalogEntry[] = [
	[
		"mode-sf2",
		"Slender Fortress",
		"Models, materials and sounds of the bosses on Titan's Slender Fortress servers.",
		840,
		5210,
		"not_installed",
	],
	[
		"maps-slender",
		"Slender Fortress Maps",
		"Slender Fortress maps from Titan's map library.",
		1120,
		34,
		"not_installed",
	],
];

const INSTALLED = ["mode-mvm", "maps-mvm", "mode-ff2", "mode-vsh"];

export const hasCollections = (scenarios: ReadonlySet<string>) =>
	scenarios.has("collections") || scenarios.has("collection-maps");

export const mockCollections = (scenarios: ReadonlySet<string>) =>
	hasCollections(scenarios) ? COLLECTIONS : [];

export function collectionPacks(scenarios: ReadonlySet<string>): PackView[] {
	const installed = scenarios.has("collection-maps")
		? [...INSTALLED, "maps-slender"]
		: INSTALLED;
	return [...catalogPacks(), ...catalogPacks(SLENDER)].map(
		(pack): PackView =>
			installed.includes(pack.key) && pack.remote
				? {
						...pack,
						local: {
							fileCount: pack.remote.fileCount,
							installedAt: Math.floor(Date.now() / 1000) - 86_400,
							size: pack.remote.totalSize,
							treeHash: pack.remote.treeHash,
							version: pack.remote.version,
						},
						status: "installed",
					}
				: pack
	);
}
