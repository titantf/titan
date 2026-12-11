// Where the builder keeps the layout between visits. The builder only talks
// to a HudLayoutStore, so where the layout lives can change without the
// builder changing: this browser's storage today, a saved HUD on the account
// once creations reach titan.tf (that store implements the same two calls).

import type { HudLayout } from "@hype/tf-hud";

import { layoutText, readLayout } from "./layout-file";

export interface HudLayoutStore {
	/**
	 * The kept layout, or undefined when there is none this version can read
	 * (a kept layout of an older schema is dropped, never patched).
	 */
	load: () => Promise<HudLayout | undefined>;
	/** Keeps the layout; called after every change. */
	save: (layout: HudLayout) => Promise<void>;
}

/** The localStorage key of the kept layout. */
export const LAYOUT_KEY = "titan.hud.layout";

/** What the browser store needs of window.localStorage. */
export type KeyValueStorage = Pick<
	Storage,
	"getItem" | "removeItem" | "setItem"
>;

/**
 * A store in this browser's local storage. Storage can be off (a private
 * window, strict settings): then nothing is kept and nothing breaks.
 */
export function browserLayoutStore(
	storage: () => KeyValueStorage = () => window.localStorage
): HudLayoutStore {
	function attempt<T>(run: (store: KeyValueStorage) => T): T | undefined {
		try {
			return run(storage());
		} catch {
			// Storage is off: nothing is kept, the caller gets undefined.
		}
	}
	return {
		load: () => {
			const text = attempt((store) => store.getItem(LAYOUT_KEY));
			if (text === null || text === undefined) {
				return Promise.resolve(undefined);
			}
			const read = readLayout(text);
			if (read.ok) {
				return Promise.resolve(read.layout);
			}
			attempt((store) => store.removeItem(LAYOUT_KEY));
			return Promise.resolve(undefined);
		},
		save: (layout) => {
			attempt((store) => store.setItem(LAYOUT_KEY, layoutText(layout)));
			return Promise.resolve();
		},
	};
}
