// The last file Easy SFM rendered, kept in this browser until it is removed,
// replaced by the next one, or a week old: a render takes minutes, so closing
// the page before saving the file must not lose it.

import { type IdbSlot, idbSlot } from "@/lib/idb-slot";

export interface RenderedFile {
	/** The user id of who made it; absent: made while signed out. */
	account?: string;
	blob: Blob;
	made: number;
	/** The file's name with its extension. */
	name: string;
}

/** How long a render is offered again. */
export const RENDER_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

export interface RenderStore {
	/** Forgets the kept file. */
	forget: () => Promise<void>;
	/** Keeps `file` in place of the last one. */
	keep: (file: RenderedFile) => Promise<void>;
	/**
	 * The file still kept at `now` for `viewer` (a user id, null while signed
	 * out); null with none. Another player's stays kept for them.
	 */
	last: (now: number, viewer: string | null) => Promise<RenderedFile | null>;
}

/**
 * Nothing here ever throws: with storage off or full, a render is on the page
 * until it is closed, as before.
 */
export function createRenderStore(slot: IdbSlot<RenderedFile>): RenderStore {
	const write = async (file: RenderedFile | null) => {
		try {
			await slot.write(file);
			return true;
		} catch {
			return false;
		}
	};
	return {
		async forget() {
			await write(null);
		},
		async keep(file) {
			// Too large to keep: an older film must not come back in its place.
			if (!(await write(file))) {
				await write(null);
			}
		},
		async last(now, viewer) {
			const file = await slot.read();
			if (file && now - file.made > RENDER_KEPT_MS) {
				await write(null);
				return null;
			}
			return file?.account && file.account !== viewer ? null : file;
		},
	};
}

export const renders = createRenderStore(
	idbSlot<RenderedFile>({
		key: "last",
		name: "titan-studio-render",
		store: "file",
	})
);
