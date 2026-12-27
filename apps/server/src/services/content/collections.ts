// Collections: the content packs of one game mode on one card in Titan
// Launcher's Downloads, such as a mode's maps and its models and sounds
// (titantf/titan#1542). `GET /content/packs` sends them beside the packs, so
// a new collection needs no launcher release. Launchers that predate them
// ignore the field and keep the plain list.

/** What a part brings: maps to play on, or models, materials and sounds. */
export type CollectionPartKind = "assets" | "maps";

export interface CollectionPart {
	/** Key of the content pack. */
	key: string;
	kind: CollectionPartKind;
}

export interface ContentCollection {
	description: string;
	key: string;
	name: string;
	parts: CollectionPart[];
}

/** In the order the launcher shows them. Keys never change: links use them. */
export const CONTENT_COLLECTIONS: readonly ContentCollection[] = [
	{
		description:
			"Everything for Titan's Mann vs Machine servers: the mission models and sounds, and the custom maps they are played on.",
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

/**
 * The collections for a list of packs. A part that isn't listed is left out,
 * and a collection needs two parts: one alone is just that pack.
 */
export function collectionsFor(
	packs: readonly { key: string }[],
	collections: readonly ContentCollection[] = CONTENT_COLLECTIONS
): ContentCollection[] {
	const listed = new Set(packs.map((pack) => pack.key));
	return collections
		.map((collection) => ({
			...collection,
			parts: collection.parts.filter((part) => listed.has(part.key)),
		}))
		.filter((collection) => collection.parts.length > 1);
}
