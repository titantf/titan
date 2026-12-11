// Turns the layout's font list into families the scheme can name, reading the
// real family name out of every uploaded file.

import { builtinFamily } from "../fonts/builtin";
import type { FontInfo } from "../fonts/sfnt";
import { FontFileError, readFontInfo } from "../fonts/sfnt";
import type { FontSource } from "../schema/layout";
import { HudCompileError } from "./errors";

export interface LoadedFont {
	family: string;
	/** Set for uploaded fonts: where the file goes in the HUD and its bytes. */
	file?: { bytes: Uint8Array; path: string };
	id: string;
}

function readUpload(file: string, bytes: Uint8Array): FontInfo {
	try {
		return readFontInfo(bytes);
	} catch (error) {
		if (error instanceof FontFileError) {
			throw new HudCompileError(`${file}: ${error.message}`, { cause: error });
		}
		throw error;
	}
}

export function loadFonts(
	sources: readonly FontSource[],
	uploads: ReadonlyMap<string, Uint8Array>
): Map<string, LoadedFont> {
	const loaded = new Map<string, LoadedFont>();
	for (const source of sources) {
		if (source.kind === "builtin") {
			loaded.set(source.id, {
				family: builtinFamily(source.builtin),
				id: source.id,
			});
			continue;
		}
		const bytes = uploads.get(source.id);
		if (!bytes) {
			throw new HudCompileError(
				`The font file for ${source.id} (${source.file}) was not sent`
			);
		}
		const info = readUpload(source.file, bytes);
		loaded.set(source.id, {
			family: info.family,
			file: {
				bytes,
				path: `resource/fonts/titan_${source.id.toLowerCase()}.${info.format}`,
			},
			id: source.id,
		});
	}
	for (const id of uploads.keys()) {
		if (!loaded.has(id)) {
			throw new HudCompileError(
				`A font file was sent for ${id}, which the layout does not list`
			);
		}
	}
	return loaded;
}
