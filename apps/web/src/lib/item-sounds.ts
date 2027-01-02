// Where a sound item's real file is. The game plays
// `Titan2.1/Content/Items/<folder>/<name>.mp3` (staff-item-kinds.ts, one
// folder per sound kind); FastDL keeps it bzip2-packed, and the site's
// /item-sounds route (app/item-sounds) unpacks it for the browser. Voice
// packs keep their lines in a folder of their own (lib/item-sound-packs.ts).
// Items that play TF2's own files have copies of them (contracts
// stock-sounds.ts), which the /tf2-sounds route passes on.
import {
	ITEM_FUNCTION_FORMATS,
	ITEM_KINDS,
	SOUND_ITEM_TYPES,
} from "@hype/contracts/staff-item-kinds";
import { stockSoundFiles, stockSoundName } from "@hype/contracts/stock-sounds";

import { type SoundClipGroup, voicePack } from "./item-sound-packs";

export type { SoundClipGroup } from "./item-sound-packs";

/** FastDL root of the game content (docs/ops/fastdl.md). */
export const FASTDL_BASE = "https://zeus.titan.tf/tf";

/** The sound folder of each item type that has one. */
const FOLDER_BY_TYPE = new Map<string, number>(
	ITEM_KINDS.flatMap((kind) =>
		kind.soundDir === undefined
			? []
			: kind.types.map((type) => [type, kind.soundDir] as [string, number])
	)
);

/** Every sound folder an item can use (the route serves only these). */
export const ITEM_SOUND_FOLDERS: ReadonlySet<number> = new Set(
	FOLDER_BY_TYPE.values()
);

const SOUND_NAME = ITEM_FUNCTION_FORMATS.sound as RegExp;
const SOUND_WITH_LOOP = ITEM_FUNCTION_FORMATS.soundSeconds as RegExp;

export interface ItemSound {
	/**
	 * The lines of an item with more than one, a voice pack's per class, as
	 * same-origin URLs; `url` is the first. Null for an item with one sound.
	 */
	clips: SoundClipUrls[] | null;
	/** How long one loop lasts (Dispenser Themes), else null. */
	loopSeconds: number | null;
	name: string;
	/** Same-origin URL of the .mp3. */
	url: string;
}

export interface SoundClipUrls extends Omit<SoundClipGroup, "files"> {
	urls: string[];
}

/** Same-origin URL of a file in an item sound folder. */
const soundUrl = (folder: number, path: string): string =>
	`/item-sounds/${folder}/${path}`;

/** Same-origin URL of the copy of one of TF2's own files. */
const stockSoundUrl = (file: string): string =>
	`/tf2-sounds/${stockSoundName(file)}.mp3`;

/** Whether items of this type play a sound (and so get a play button). */
export const isSoundItemType = (type: string | null | undefined): boolean =>
	type ? SOUND_ITEM_TYPES.has(type.trim()) : false;

/** Whether a file name is one an item sound may have. */
export const isItemSoundName = (name: string): boolean => SOUND_NAME.test(name);

/** The sound of an item, or null when it plays none. */
export function itemSound(
	type: string | null | undefined,
	fn: string | null | undefined
): ItemSound | null {
	const value = (fn ?? "").trim();
	if (!(type && isSoundItemType(type) && value)) {
		return null;
	}
	let name = value;
	let loopSeconds: number | null = null;
	const looped = SOUND_WITH_LOOP.exec(value);
	if (looped) {
		name = looped[1] ?? "";
		loopSeconds = Number(looped[2]) || null;
	}
	if (!isItemSoundName(name)) {
		return null;
	}
	const stock = stockSoundFiles(type, name)?.map(stockSoundUrl);
	if (stock?.[0]) {
		return {
			clips: stock.length > 1 ? [{ label: "Lines", urls: stock }] : null,
			loopSeconds,
			name,
			url: stock[0],
		};
	}
	const folder = FOLDER_BY_TYPE.get(type.trim());
	if (folder === undefined) {
		return null;
	}
	const pack = voicePack(folder, name);
	if (pack) {
		const clips = pack.map((group) => ({
			label: group.label,
			urls: group.files.map((file) => soundUrl(folder, file)),
		}));
		return {
			clips,
			loopSeconds,
			name,
			url: clips[0]?.urls[0] ?? soundUrl(folder, `${name}.mp3`),
		};
	}
	return {
		clips: null,
		loopSeconds,
		name,
		url: soundUrl(folder, `${name}.mp3`),
	};
}

/** Every URL an item's sound may play (all lines of a voice pack). */
export const itemSoundUrls = (sound: ItemSound): string[] =>
	sound.clips ? sound.clips.flatMap((group) => group.urls) : [sound.url];

/**
 * The packed file on FastDL. `path` is the file inside the folder, with its
 * extension: "748.mp3", or "750/scout01.wav" in a voice pack.
 */
export const fastDlSoundUrl = (folder: number, path: string): string =>
	`${FASTDL_BASE}/sound/Titan2.1/Content/Items/${folder}/${path}.bz2`;
