// A layout as text: the layout as JSON with its schemaVersion, checked with
// the engine's own schema on the way in. Kept layouts and layout files both
// go through here; an older or broken layout is refused, never patched.

import type { HudLayout } from "@hype/tf-hud";
import { hudLayoutSchema } from "@hype/tf-hud";

/** The first problem the schema found, with where it is. */
export function issueText(
	issues: readonly { message: string; path: readonly PropertyKey[] }[]
): string {
	const [issue] = issues;
	const where = issue?.path.map(String).join(".") ?? "";
	return `This layout can't be used: ${where ? `${where} ` : ""}${issue?.message ?? "not valid"}`;
}

export type ReadLayout =
	| { layout: HudLayout; ok: true }
	| { error: string; ok: false };

/** A layout read from text, or why it can't be used. */
export function readLayout(text: string): ReadLayout {
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		return { error: "This file isn't a HUD layout", ok: false };
	}
	const result = hudLayoutSchema.safeParse(json);
	if (!result.success) {
		return { error: issueText(result.error.issues), ok: false };
	}
	return { layout: result.data, ok: true };
}

export function layoutText(layout: HudLayout): string {
	return JSON.stringify(layout);
}

const NOT_FILE = /[^a-z0-9]+/giu;
const EDGE_DASHES = /^-+|-+$/gu;

/** The name a layout file is saved under. */
export function layoutFileName(layout: HudLayout): string {
	const slug =
		layout.name.replace(NOT_FILE, "-").replace(EDGE_DASHES, "").toLowerCase() ||
		"hud";
	return `${slug}.titan-hud.json`;
}

/** The layout as a file to save. */
export function layoutFile(layout: HudLayout): { blob: Blob; name: string } {
	return {
		blob: new Blob([JSON.stringify(layout, null, "\t")], {
			type: "application/json",
		}),
		name: layoutFileName(layout),
	};
}
