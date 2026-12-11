// Read access to TF2's default HUD as the game sees it on Windows: each file
// with its conditions applied and its #base files merged in.

import type { HudBase } from "../base/base-dir";
import type { PanelRef } from "../catalogue/types";
import { normalisePath, resolveRelative } from "../paths";
import type { KvPair } from "../vdf/model";
import { findPath, rootBlock } from "../vdf/model";
import { parseVdf } from "../vdf/parse";
import { resolveFile } from "../vdf/resolve";

export class BaseView {
	readonly #base: HudBase;
	readonly #resolved = new Map<string, KvPair[]>();

	constructor(base: HudBase) {
		this.#base = base;
	}

	get patchVersion(): string {
		return this.#base.patchVersion;
	}

	has(file: string): boolean {
		return this.#base.has(file);
	}

	/** The raw text of a default file; throws when TF2 has no such file. */
	text(file: string): string {
		const text = this.#base.read(file);
		if (text === undefined) {
			throw new Error(`TF2's HUD has no ${file}`);
		}
		return text;
	}

	/** The root's pairs after conditions and #base merging. */
	resolved(file: string): KvPair[] {
		const key = normalisePath(file);
		let pairs = this.#resolved.get(key);
		if (!pairs) {
			({ pairs } = resolveFile(key, (path) => this.#base.read(path)));
			this.#resolved.set(key, pairs);
		}
		return pairs;
	}

	/** The keys of one panel, or undefined when the default lacks it. */
	panel(ref: PanelRef): KvPair[] | undefined {
		if (!this.has(ref.file)) {
			return;
		}
		return findPath(this.resolved(ref.file), ref.panel);
	}

	/** The name of the file's root block, such as "Resource/UI/HudPlayerHealth.res". */
	rootName(file: string): string {
		return rootBlock(parseVdf(this.text(file))).key;
	}

	/** The file and every file it pulls in through #base, recursively. */
	baseChain(file: string): string[] {
		const chain: string[] = [];
		const visit = (path: string) => {
			const key = normalisePath(path);
			if (chain.includes(key) || !this.has(key)) {
				return;
			}
			chain.push(key);
			for (const directive of parseVdf(this.text(key)).directives) {
				if (directive.kind === "base") {
					visit(resolveRelative(key, directive.path));
				}
			}
		};
		visit(file);
		return chain;
	}
}
