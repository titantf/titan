// Uploaded fonts: checked with the engine's own reader (the same error the
// compiler would give) and kept in this browser's IndexedDB next to the
// layout, so a reload still draws them and can still send them to the
// compiler. Storage that is off keeps uploads for this visit only.

import { TF2_HUD_LIMITS } from "@hype/contracts/tf2-hud";
import {
	FontFileError,
	type FontInfo,
	type FontSource,
	readFontInfo,
} from "@hype/tf-hud";

export interface FontFile {
	bytes: Uint8Array<ArrayBuffer>;
	info: FontInfo;
	name: string;
}

const DB = "titan-hud";
const STORE = "fonts";

function openDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

/** Runs one request on the font store; storage that is off gives undefined. */
async function inStore<T>(
	mode: IDBTransactionMode,
	run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | undefined> {
	try {
		const db = await openDb();
		return await new Promise<T>((resolve, reject) => {
			const request = run(db.transaction(STORE, mode).objectStore(STORE));
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		}).finally(() => db.close());
	} catch {
		// IndexedDB can be off (a private window): then nothing is kept.
	}
}

/** Every font file this browser kept, by layout font id. */
export async function keptFontFiles(): Promise<Map<string, FontFile>> {
	const keys = await inStore<IDBValidKey[]>("readonly", (store) =>
		store.getAllKeys()
	);
	const found = await Promise.all(
		(keys ?? []).map(async (key) => {
			const id = String(key);
			const file = await inStore<FontFile>("readonly", (store) =>
				store.get(id)
			);
			return [id, file] as const;
		})
	);
	const kept = new Map<string, FontFile>();
	for (const [id, file] of found) {
		if (file) {
			kept.set(id, file);
		}
	}
	return kept;
}

export async function keepFontFile(id: string, file: FontFile): Promise<void> {
	await inStore("readwrite", (store) => store.put(file, id));
}

/** A font file's bytes as the engine's reader sees them, or why it can't be used. */
export function checkFontBytes(
	name: string,
	bytes: Uint8Array<ArrayBuffer>
): FontFile | { error: string } {
	if (bytes.byteLength > TF2_HUD_LIMITS.fontBytes) {
		return {
			error: `${name} is over ${Math.round(TF2_HUD_LIMITS.fontBytes / 1024)} KB`,
		};
	}
	try {
		return { bytes, info: readFontInfo(bytes), name };
	} catch (error) {
		if (error instanceof FontFileError) {
			return { error: `${name}: ${error.message}` };
		}
		throw error;
	}
}

/** Reads an uploaded file, or gives the engine's reason it can't be used. */
export async function readFontFile(
	file: File
): Promise<FontFile | { error: string }> {
	return checkFontBytes(file.name, new Uint8Array(await file.arrayBuffer()));
}

/**
 * A layout id for a new upload that no other HUD has either: the files of
 * every HUD are kept in one place, by this id (#5363).
 */
export function newUploadId(): string {
	return `upload${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

/**
 * The kept file of a layout's font. Older layouts all count from `upload1`,
 * so a file under the font's id can be another HUD's: its name tells.
 */
export function fileOfFont(
	files: ReadonlyMap<string, FontFile>,
	font: FontSource
): FontFile | undefined {
	const file = font.kind === "upload" ? files.get(font.id) : undefined;
	return file && font.kind === "upload" && file.name === font.file
		? file
		: undefined;
}
