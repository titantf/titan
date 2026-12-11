// The keys a layout changes, per file and panel. Each file ends up as a small
// KeyValues document holding only those keys, laid over the default with #base.

import { normalisePath } from "../paths";
import type { KvPair } from "../vdf/model";
import { isBlock, sameKey } from "../vdf/model";

/** The block at this path, made on the way when missing. */
function blockAt(pairs: KvPair[], path: readonly string[]): KvPair[] {
	let current = pairs;
	for (const key of path) {
		let next = current.find(
			(pair): pair is KvPair & { value: KvPair[] } =>
				sameKey(pair.key, key) && isBlock(pair)
		);
		if (!next) {
			next = { key, value: [] };
			current.push(next);
		}
		current = next.value;
	}
	return current;
}

function setLeaf(pairs: KvPair[], key: string, value: string): void {
	const existing = pairs.find(
		(pair) => sameKey(pair.key, key) && !isBlock(pair)
	);
	if (existing) {
		existing.value = value;
	} else {
		pairs.push({ key, value });
	}
}

export class Overrides {
	readonly #files = new Map<string, KvPair[]>();

	#root(file: string): KvPair[] {
		const key = normalisePath(file);
		let root = this.#files.get(key);
		if (!root) {
			root = [];
			this.#files.set(key, root);
		}
		return root;
	}

	/** Sets one key in a panel; the last value set wins. */
	set(
		file: string,
		panel: readonly string[],
		key: string,
		value: string
	): void {
		setLeaf(blockAt(this.#root(file), panel), key, value);
	}

	/** Writes every key of a panel the default HUD does not have. */
	create(
		file: string,
		panel: readonly string[],
		keys: Readonly<Record<string, string>>
	): void {
		const block = blockAt(this.#root(file), panel);
		for (const [key, value] of Object.entries(keys)) {
			setLeaf(block, key, value);
		}
	}

	/** Changed files with their root pairs, in the order first touched. */
	files(): [string, KvPair[]][] {
		return [...this.#files.entries()];
	}
}
