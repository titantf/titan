// One compile of the HUD builder: the posted layout checked against the
// engine's schema, every uploaded file read as a font (signature, table
// directory, name table) before it can reach the zip, the HUD built on TF2's
// base and packed. The compiler's time and the size of what it made are
// checked against TF2_HUD_LIMITS; the file name is built here from the
// layout's name, never taken from the request.

import type { Tf2HudIssue } from "@hype/contracts/tf2-hud";
import { TF2_HUD_ERROR_CODES, TF2_HUD_LIMITS } from "@hype/contracts/tf2-hud";
import type { HudLayout } from "@hype/tf-hud";
import { FontFileError, hudLayoutSchema, readFontInfo } from "@hype/tf-hud";
import type { HudBase } from "@hype/tf-hud/server";
import { compileHud, HudCompileError, packHud } from "@hype/tf-hud/server";

import { HttpError } from "../../../lib/errors";

export interface HudDownload {
	/** "<folder>.zip": lower case letters, digits and dashes only. */
	fileName: string;
	zip: Uint8Array<ArrayBuffer>;
}

/** The layout as the engine's schema reads it, or 400 with where it fails. */
export function checkLayout(json: unknown): HudLayout {
	const result = hudLayoutSchema.safeParse(json);
	if (result.success) {
		return result.data;
	}
	const issues: Tf2HudIssue[] = result.error.issues
		.slice(0, TF2_HUD_LIMITS.issues)
		.map((issue) => ({
			message: issue.message,
			path: issue.path.map(String).join("."),
		}));
	throw new HttpError(
		400,
		TF2_HUD_ERROR_CODES.layoutInvalid,
		"The layout is not valid",
		{ issues }
	);
}

function refused(code: string, message: string): HttpError {
	return new HttpError(422, code, message);
}

/**
 * Every upload the layout lists was sent, nothing else was, and each file is
 * a TrueType or OpenType font the engine's reader accepts.
 */
export function checkFonts(
	layout: HudLayout,
	fonts: ReadonlyMap<string, Uint8Array>
): void {
	const uploads = new Map(
		layout.fonts.flatMap((font) =>
			font.kind === "upload" ? [[font.id, font.file] as const] : []
		)
	);
	for (const id of fonts.keys()) {
		if (!uploads.has(id)) {
			throw refused(
				TF2_HUD_ERROR_CODES.compileFailed,
				"A font file was sent that the layout does not list"
			);
		}
	}
	for (const [id, file] of uploads) {
		const bytes = fonts.get(id);
		if (!bytes) {
			throw refused(
				TF2_HUD_ERROR_CODES.compileFailed,
				`The font file ${file} was not sent`
			);
		}
		try {
			readFontInfo(bytes);
		} catch (error) {
			if (error instanceof FontFileError) {
				throw refused(
					TF2_HUD_ERROR_CODES.fontInvalid,
					`${file}: ${error.message}`
				);
			}
			throw error;
		}
	}
}

function overTime(startedAt: number, now: () => number): boolean {
	return now() - startedAt > TF2_HUD_LIMITS.compileMs;
}

/**
 * A posted layout and its fonts as a download: the layout and the fonts are
 * checked first, then the HUD is built on TF2's base and packed. The
 * compiler works on capped input and in one go (about 0.1 s at the caps), so
 * its time is checked after each step: a compile over
 * TF2_HUD_LIMITS.compileMs stops there and answers 503.
 */
export function buildHudDownload(
	posted: { fonts: ReadonlyMap<string, Uint8Array>; layout: unknown },
	hudBase: HudBase,
	now: () => number = () => performance.now()
): HudDownload {
	const layout = checkLayout(posted.layout);
	checkFonts(layout, posted.fonts);
	const startedAt = now();
	const timeout = () =>
		new HttpError(
			503,
			TF2_HUD_ERROR_CODES.compileTimeout,
			"The HUD took too long to build. Try again in a moment"
		);
	let hud: ReturnType<typeof compileHud>;
	try {
		hud = compileHud(layout, { base: hudBase, fonts: posted.fonts });
	} catch (error) {
		if (error instanceof HudCompileError) {
			throw refused(TF2_HUD_ERROR_CODES.compileFailed, error.message);
		}
		throw error;
	}
	if (overTime(startedAt, now)) {
		throw timeout();
	}
	const zip = packHud(hud);
	if (overTime(startedAt, now)) {
		throw timeout();
	}
	if (zip.byteLength > TF2_HUD_LIMITS.zipBytes) {
		throw refused(
			TF2_HUD_ERROR_CODES.outputTooLarge,
			`The HUD is over ${Math.round(TF2_HUD_LIMITS.zipBytes / 1024)} KB. Use smaller font files`
		);
	}
	return { fileName: `${hud.folder}.zip`, zip };
}
