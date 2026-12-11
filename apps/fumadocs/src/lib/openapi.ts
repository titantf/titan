import type { Document } from "fumadocs-openapi";
import { createOpenAPI } from "fumadocs-openapi/server";

import spec from "../../openapi.json";
import { operationFileName, publicReference } from "./openapi-document";
import { siteUrl } from "./shared";

/** The schema ID of the Hype API in Fumadocs OpenAPI. */
export const API_DOCUMENT_ID = "hype";

/** Where the generated reference pages live under `content/docs`. */
export const API_REFERENCE_DIR = "api";

/**
 * Bundled with the server code (imported, not read from disk), so the
 * standalone image needs no extra file and no network at build or run time.
 */
export const openapi = createOpenAPI({
	input: {
		[API_DOCUMENT_ID]: () =>
			publicReference(spec as unknown as Document, siteUrl),
	},
});

/**
 * One page per operation, in a folder per tag, with readable file names.
 * Paths use `/` on every OS, and the generated root `api/meta.json` is
 * dropped so `content/docs/api/meta.json` (title, Overview first, the
 * Reference separator) decides the folder.
 */
export async function openapiPages(): Promise<ReferenceSource> {
	const generated = await referenceSource();
	const rootMeta = `${API_REFERENCE_DIR}/meta.json`;
	return {
		...generated,
		files: generated.files
			.map((file) => ({ ...file, path: file.path.replaceAll("\\", "/") }))
			.filter((file) => !(file.type === "meta" && file.path === rootMeta)),
	};
}

type ReferenceSource = Awaited<ReturnType<typeof referenceSource>>;

const referenceSource = () =>
	openapi.staticSource({
		baseDir: API_REFERENCE_DIR,
		groupBy: "tag",
		meta: true,
		name(output) {
			if (output.type !== "operation") {
				return output.item.name;
			}
			const found = this.fromExtractedOperation(output.item);
			const operation = found?.operation;
			const tag = operation?.tags?.[0] ?? "unknown";
			// The server always sets operationId; the fallback is its own formula.
			const { method, path } = output.item;
			return operationFileName(
				operation?.operationId ??
					`${method}${path.replace(/[^a-zA-Z0-9]+/gu, "_")}`,
				tag
			);
		},
		per: "operation",
	});
