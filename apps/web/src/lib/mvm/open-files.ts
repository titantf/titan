// Opens chosen or pasted .pop files as a mission (#919). A mission with
// template files of its own is opened together with those, so it can be tested
// and sent in without them.

import { baseName, pickMission } from "@hype/contracts/mvm/pop-bases";

import { type ImportResult, importPop } from "./pop-import";
import { loadShippedFiles } from "./presets/load";

/** Files bigger than this are not popfiles. */
const MAX_BYTES = 2_000_000;

export interface PopFile {
	/** Its name as chosen: the mission gets its name from it. */
	name: string;
	text: string;
}

/** Chosen files by `baseName`. */
export type PopFiles = ReadonlyMap<string, PopFile>;

/** What the maker chose, or pasted, so far. */
export interface PopSource {
	files: PopFiles;
	/** The map to use when the file name does not name one. */
	map: string;
	/** The pasted text; null when the mission is among the files. */
	pasted: string | null;
}

export type OpenedPop = Extract<ImportResult, { ok: true }>;

/**
 * A file's text. Old files are often in Windows' own letters and not UTF-8,
 * which would turn their names and comments into question marks.
 */
export function decodePop(bytes: Uint8Array): string {
	if (bytes[0] === 0xff && bytes[1] === 0xfe) {
		return new TextDecoder("utf-16le").decode(bytes);
	}
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder("windows-1252").decode(bytes);
	}
}

/** The chosen files' texts. Throws when one cannot be a popfile. */
export async function readPopFiles(chosen: readonly File[]): Promise<PopFiles> {
	const tooBig = chosen.find((file) => file.size > MAX_BYTES);
	if (tooBig) {
		throw new Error(`${tooBig.name} is too big to be a .pop file`);
	}
	const files = chosen.map(
		async (file): Promise<[string, PopFile]> => [
			baseName(file.name),
			{
				name: file.name,
				text: decodePop(new Uint8Array(await file.arrayBuffer())),
			},
		]
	);
	return new Map(await Promise.all(files));
}

const knownMaps = async (): Promise<string[]> =>
	Object.keys((await import("@hype/contracts/mvm/map-spawns")).MAP_SPAWNS);

/** The mission in what was chosen. Throws an error that says what is wrong. */
export async function openPop({
	files,
	map,
	pasted,
}: PopSource): Promise<OpenedPop> {
	const texts = new Map([...files].map(([key, { text }]) => [key, text]));
	const picked = pasted === null ? files.get(pickMission(texts) ?? "") : null;
	const source = pasted ?? picked?.text;
	if (source === undefined) {
		throw new Error("Choose one mission, with the template files it names");
	}
	const options = {
		fileName: picked?.name,
		map,
		maps: picked ? await knownMaps() : [],
	};
	const alone = importPop(source, options);
	const isWhole = alone.ok && !alone.missing.some((one) => texts.has(one));
	// TF2's own files are only needed to put others in the right order.
	const result =
		!alone.ok || isWhole
			? alone
			: importPop(source, {
					...options,
					files: new Map([...texts, ...(await loadShippedFiles())]),
				});
	if (!result.ok) {
		throw new Error(result.error);
	}
	return result;
}

/** Whether the maker has something to read before the mission opens. */
export const hasNews = ({ mended, missing }: OpenedPop): boolean =>
	mended.length + missing.length > 0;
