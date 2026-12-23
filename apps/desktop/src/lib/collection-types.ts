// Collections as titan.tf sends them with the pack list
// (src-tauri/src/content/collections.rs, #1542).

export interface CollectionPart {
	/** The pack's key. */
	key: string;
	/** `maps` or `assets` (models, materials and sounds). */
	kind: string;
}

export interface ContentCollection {
	description: string;
	key: string;
	name: string;
	parts: CollectionPart[];
}
