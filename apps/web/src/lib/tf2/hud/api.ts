// The builder's two calls to titan.tf's API: TF2's default placement of
// every panel (read from the game's files on the server), and the compiler,
// which turns a layout and its uploaded fonts into a zip for tf/custom.

import {
	fetchWithTimeout,
	MUTATION_TIMEOUT_MS,
	parseApiResponse,
} from "@hype/contracts/http-client";
import type { Tf2HudDefaultsBody } from "@hype/contracts/tf2-hud";
import {
	TF2_HUD_COMPILE_PATH,
	TF2_HUD_DEFAULTS_PATH,
	TF2_HUD_FONT_FIELD,
	TF2_HUD_LAYOUT_FIELD,
} from "@hype/contracts/tf2-hud";
import type { HudLayout } from "@hype/tf-hud";
import { HUD_LAYOUT_VERSION } from "@hype/tf-hud";
import type { HudDefaults } from "@hype/tf-hud/server";

import { api } from "@/lib/api-client";

/** The server mounts these (apps/server/src/routes/tf2-hud.ts at /api/hud); one spelling in contracts. */
export const HUD_DEFAULTS_PATH = TF2_HUD_DEFAULTS_PATH;
export const HUD_COMPILE_PATH = TF2_HUD_COMPILE_PATH;

/** An uploaded font file, sent as "font:<id>" next to the layout. */
export interface FontUpload {
	file: Blob;
	id: string;
	name: string;
}

/** The server compiles a different layout version than this page edits. */
export class HudVersionError extends Error {
	constructor(server: number) {
		super(
			`The server builds layout version ${server}, this page edits ${HUD_LAYOUT_VERSION}. Reload the page.`
		);
		this.name = "HudVersionError";
	}
}

export async function fetchDefaults(
	signal?: AbortSignal
): Promise<HudDefaults> {
	const body = await api.get<Tf2HudDefaultsBody<HudDefaults>>(
		HUD_DEFAULTS_PATH,
		undefined,
		{ signal }
	);
	if (body.schemaVersion !== HUD_LAYOUT_VERSION) {
		throw new HudVersionError(body.schemaVersion);
	}
	return body.defaults;
}

/** The request body: the layout as JSON alone, or with its fonts as multipart. */
export function compileBody(
	layout: HudLayout,
	uploads: readonly FontUpload[]
): { body: BodyInit; headers: HeadersInit } {
	const json = JSON.stringify(layout);
	if (uploads.length === 0) {
		return { body: json, headers: { "Content-Type": "application/json" } };
	}
	const form = new FormData();
	form.set(TF2_HUD_LAYOUT_FIELD, json);
	for (const upload of uploads) {
		form.set(`${TF2_HUD_FONT_FIELD}${upload.id}`, upload.file, upload.name);
	}
	return { body: form, headers: {} };
}

export interface CompiledZip {
	blob: Blob;
	name: string;
}

const ZIP_NAME = /filename="(?<filename>[^"]+)"/u;
const FALLBACK_ZIP = "titan-hud.zip";

/** Posts the layout to the compiler; a refusal throws the API's own error. */
export async function compileLayout(
	layout: HudLayout,
	uploads: readonly FontUpload[]
): Promise<CompiledZip> {
	const { body, headers } = compileBody(layout, uploads);
	const response = await fetchWithTimeout(
		fetch,
		HUD_COMPILE_PATH,
		{ body, credentials: "include", headers, method: "POST" },
		MUTATION_TIMEOUT_MS
	);
	if (!response.ok) {
		await parseApiResponse(response);
	}
	const disposition = response.headers.get("Content-Disposition") ?? "";
	const name = ZIP_NAME.exec(disposition)?.[1] ?? FALLBACK_ZIP;
	return { blob: await response.blob(), name };
}

/** Hands a file to the browser's downloads. */
export function saveFile(blob: Blob, name: string): void {
	const href = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = href;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(href);
}
