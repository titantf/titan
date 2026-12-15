/**
 * GET routes of apps/server, read from the code's own route registry at a
 * git ref (./source.ts): the exported OpenAPI document
 * (apps/fumadocs/openapi.json, kept current by `bun run openapi:export` and
 * the openapi-coverage test) plus the routes it leaves out on purpose
 * (apps/server/src/openapi-undocumented.json).
 */
import type { CodeSource } from "./source";

export interface ApiRoute {
	/** Area for grouping in the report: `/api/<area>/...`. */
	area: string;
	/** Security schemes the route needs (`session`, `bearer`); empty: public. */
	auth: string[];
	/** Path params with a closed list of values (OpenAPI `enum`). */
	enums: Record<string, string[]>;
	/** `{name}` placeholders in order. */
	params: string[];
	/** Path with `{name}` placeholders, e.g. `/api/servers/{id}`. */
	path: string;
	/** Not in the OpenAPI document (listed as undocumented). */
	undocumented: boolean;
}

const PARAM = /\{([^}]+)\}/g;
const GET_LINE = /^GET\s+(\S+)$/;

export const paramsOf = (path: string) =>
	[...path.matchAll(PARAM)].map((match) => match[1] ?? "");

export const areaOf = (path: string) => path.split("/")[2] ?? "";

interface OpenApiParameter {
	in?: string;
	name?: string;
	schema?: { enum?: unknown[] };
}

interface OpenApiGet {
	parameters?: OpenApiParameter[];
	security?: Record<string, unknown>[];
}

interface OpenApiDocument {
	paths?: Record<string, Record<string, unknown>>;
}

function toRoute(
	path: string,
	undocumented: boolean,
	get: OpenApiGet = {}
): ApiRoute {
	const enums: Record<string, string[]> = {};
	for (const param of get.parameters ?? []) {
		const values = param.schema?.enum;
		if (param.in === "path" && param.name && Array.isArray(values)) {
			enums[param.name] = values.map(String);
		}
	}
	return {
		area: areaOf(path),
		auth: [...new Set((get.security ?? []).flatMap(Object.keys))],
		enums,
		params: paramsOf(path),
		path,
		undocumented,
	};
}

/** GET operations of an OpenAPI document, by path. */
export function openApiGetOps(
	document: OpenApiDocument
): Map<string, OpenApiGet> {
	const ops = new Map<string, OpenApiGet>();
	for (const [path, methods] of Object.entries(document.paths ?? {})) {
		if ("get" in methods) {
			ops.set(path, (methods.get ?? {}) as OpenApiGet);
		}
	}
	return ops;
}

/** GET paths of an OpenAPI document. */
export const openApiGets = (document: OpenApiDocument): string[] => [
	...openApiGetOps(document).keys(),
];

/** GET paths of the undocumented list (`"GET /api/x"` entries). */
export function undocumentedGets(entries: string[]): string[] {
	return entries
		.map((entry) => GET_LINE.exec(entry.trim())?.[1])
		.filter((path): path is string => Boolean(path));
}

function readJson<T>(source: CodeSource, path: string, fallback: T): T {
	const text = source.read(path);
	return text === null ? fallback : (JSON.parse(text) as T);
}

/** Every API GET route, sorted, each path once. */
export function discoverApiRoutes(
	source: CodeSource,
	openApiFile: string,
	undocumentedFile: string
): ApiRoute[] {
	const documented = openApiGetOps(readJson(source, openApiFile, {}));
	const hidden = undocumentedGets(
		readJson<string[]>(source, undocumentedFile, [])
	);
	const seen = new Set(documented.keys());
	return [
		...[...documented].map(([path, get]) => toRoute(path, false, get)),
		...hidden
			.filter((path) => !seen.has(path))
			.map((path) => toRoute(path, true)),
	].sort((a, b) => a.path.localeCompare(b.path));
}
