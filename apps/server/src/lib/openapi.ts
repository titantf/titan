/**
 * OpenAPI 3.1 document generated from the live Hono route table.
 *
 * Every route appears automatically (method + path + tag from the first path
 * segment). Request schemas come from `validate()` (zod → JSON Schema), auth
 * from `requireUser` / `requireRole()`, the `Idempotency-Key` header from
 * `idempotent()`, and optional summaries / response schemas (and the request
 * body of a route that parses it itself: `describe({ request })`) from
 * `describe()`. Nothing in the route files has to change; adding
 * `describe({ summary, response })` makes a route's entry richer. Auth
 * middleware mounted with `.use()` on a sub-router (`.use(requireUser)`,
 * `.use("*", requireRole("admin"))`, the game API's server-token check)
 * applies to the routes registered after it under its prefix, including the
 * mount root itself. A sub-router behind `requireFlag()` of a flag that is off
 * by default is left out, so a hidden feature is not listed before it ships
 * (tests that probe every route ask for it with `includeUnlisted`).
 *
 * A response schema with an id (`.meta({ id: "ThemeLook" })`) is written once,
 * in `components.schemas`, and every route points to it. Meant for a schema
 * that many answers carry; a request schema needs an id of its own.
 *
 * Limitation: a sub-router with its own `.onError` wraps its handlers, which
 * hides their metadata (the route is still listed). Rely on the global
 * `onError` instead.
 */

import type { StaffAccessKey } from "@hype/contracts/staff-access";
import type { Hono } from "hono";
import { type ZodType, z } from "zod";
import { AUTH_OPENAPI_PATHS } from "./openapi-auth";

import {
	type RouteDescription,
	type RouteMeta,
	routeMetaOf,
	type SecurityScheme,
} from "./route-meta";

type JsonSchema = Record<string, unknown>;

interface AuthMeta {
	feature?: StaffAccessKey;
	role: string;
	schemes: SecurityScheme[];
}

interface Operation {
	auth: AuthMeta | null;
	description: RouteDescription;
	idempotent: { required: boolean } | null;
	inputs: Partial<Record<string, ZodType>>;
}

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
// A Hono param starts a path segment (`/:id`, `/:id{[0-9]+}`, `/:id?`); a colon
// inside a segment is literal (`/events:batch`, Google-style custom methods).
const PARAM_RE = /(?<=\/):(\w+)(\{[^}]*\})?\??/g;

const ERROR_SCHEMA: JsonSchema = {
	properties: {
		error: {
			properties: {
				code: { type: "string" },
				details: {},
				message: { type: "string" },
				requestId: { description: "Quote it to support", type: "string" },
			},
			required: ["code", "message"],
			type: "object",
		},
	},
	required: ["error"],
	type: "object",
};

/** Every route has this answer, so the document holds the schema once. */
const ERROR_REF: JsonSchema = { $ref: "#/components/schemas/Error" };

function toJsonSchema(
	schema: ZodType,
	io: "input" | "output" = "input"
): JsonSchema {
	try {
		const out = z.toJSONSchema(schema, {
			io,
			target: "draft-2020-12",
			unrepresentable: "any",
		}) as JsonSchema;
		const { $schema: _dialect, ...rest } = out;
		return rest;
	} catch {
		return {};
	}
}

/** Moves the schemas with an id out of the paths, to `components.schemas`. */
function shareSchemas(paths: Record<string, Record<string, unknown>>) {
	const shared: Record<string, JsonSchema> = {};
	const lift = (_key: string, value: unknown) => {
		if (!(value && typeof value === "object" && "$defs" in value)) {
			return value;
		}
		const { $defs, ...rest } = value;
		for (const [id, def] of Object.entries($defs as typeof shared)) {
			const { id: _id, ...schema } = def;
			shared[id] = schema;
		}
		return rest;
	};
	const text = JSON.stringify(paths, lift);
	const point = (json: string) =>
		JSON.parse(json.replaceAll('"#/$defs/', '"#/components/schemas/'));
	return {
		paths: point(text) as typeof paths,
		schemas: point(
			JSON.stringify(
				Object.fromEntries(
					Object.entries(shared).sort(([a], [b]) => a.localeCompare(b))
				)
			)
		) as typeof shared,
	};
}

const toOpenApiPath = (path: string) => path.replace(PARAM_RE, "{$1}");

function tagOf(path: string): string {
	const segments = path.split("/").filter(Boolean);
	return (segments[0] === "api" ? segments[1] : segments[0]) ?? "root";
}

function objectParams(
	schema: ZodType | undefined,
	location: "query" | "path" | "header",
	pathParams: string[]
): JsonSchema[] {
	const params: JsonSchema[] = [];
	const json = schema ? toJsonSchema(schema) : {};
	const properties = (json.properties ?? {}) as Record<string, JsonSchema>;
	const required = new Set((json.required as string[] | undefined) ?? []);
	const names =
		location === "path"
			? [...new Set([...pathParams, ...Object.keys(properties)])]
			: Object.keys(properties);
	for (const name of names) {
		params.push({
			in: location,
			name,
			required: location === "path" ? true : required.has(name),
			schema: properties[name] ?? { type: "string" },
		});
	}
	return params;
}

function successResponse(description: RouteDescription) {
	if (String(description.status ?? 200).startsWith("3")) {
		return {
			description: "Redirect",
			headers: { Location: { schema: { type: "string" } } },
		};
	}
	const contentType = description.contentType ?? "application/json";
	let schema: unknown =
		contentType === "application/json" ? {} : { type: "string" };
	if (description.response) {
		schema = toJsonSchema(description.response, "output");
	}
	return { content: { [contentType]: { schema } }, description: "Success" };
}

/** Success, the documented domain errors (grouped by status) and `default`. */
function buildResponses(description: RouteDescription) {
	const responses: Record<string, unknown> = {
		[String(description.status ?? 200)]: successResponse(description),
	};
	const byStatus = Object.groupBy(description.errors ?? [], (e) =>
		String(e.status)
	);
	for (const [status, errors = []] of Object.entries(byStatus)) {
		responses[status] = {
			content: { "application/json": { schema: ERROR_REF } },
			description: errors
				.map((e) =>
					e.description ? `\`${e.code}\`: ${e.description}` : `\`${e.code}\``
				)
				.join("; "),
			"x-error-codes": errors.map((e) => e.code),
		};
	}
	responses.default = {
		content: { "application/json": { schema: ERROR_REF } },
		description: "Error (`{ error: { code, message, details? } }`)",
	};
	return responses;
}

function buildOperation(path: string, method: string, op: Operation) {
	const pathParams = [...path.matchAll(PARAM_RE)].map((m) => m[1] ?? "");
	const parameters = [
		...objectParams(op.inputs.param, "path", pathParams),
		...objectParams(op.inputs.query, "query", []),
		...objectParams(op.inputs.header, "header", []),
	];
	if (op.idempotent) {
		parameters.push({
			description:
				"UUID identifying one logical attempt; replays return the stored response.",
			in: "header",
			name: "Idempotency-Key",
			required: op.idempotent.required,
			schema: { format: "uuid", type: "string" },
		});
	}
	const responses = buildResponses(op.description);
	const operation: Record<string, unknown> = {
		operationId: `${method}${path.replace(/[^a-zA-Z0-9]+/g, "_")}`,
		responses,
		tags: op.description.tags ?? [tagOf(path)],
	};
	if (op.description.summary) {
		operation.summary = op.description.summary;
	}
	if (op.description.description) {
		operation.description = op.description.description;
	}
	if (op.description.deprecated) {
		operation.deprecated = true;
	}
	if (parameters.length > 0) {
		operation.parameters = parameters;
	}
	const body = op.inputs.json ?? op.inputs.form ?? op.description.request;
	if (body) {
		operation.requestBody = {
			content: {
				[op.inputs.form && !op.inputs.json
					? "multipart/form-data"
					: "application/json"]: {
					schema: toJsonSchema(body),
				},
			},
			required: true,
		};
	}
	if (op.auth) {
		operation.security = op.auth.schemes.map((scheme) => ({ [scheme]: [] }));
		operation["x-required-role"] = op.auth.role;
	}
	return operation;
}

const authOf = (meta: Extract<RouteMeta, { kind: "auth" }>): AuthMeta => ({
	feature: meta.feature,
	role: meta.role,
	schemes: meta.schemes ?? ["session"],
});

interface PrefixAuth {
	auth: AuthMeta;
	/** Mount path without the trailing `/*` (`/api/support/tickets`). */
	prefix: string;
}

/**
 * Auth inherited from `.use()` middleware registered before the route (Hono
 * only wraps routes registered after it). Covers the mount root and
 * everything below it; the most specific prefix wins.
 */
function inheritedAuth(prefixes: PrefixAuth[], path: string) {
	let best: PrefixAuth | null = null;
	for (const p of prefixes) {
		const covers = path === p.prefix || path.startsWith(`${p.prefix}/`);
		if (covers && (!best || p.prefix.length > best.prefix.length)) {
			best = p;
		}
	}
	return best?.auth ?? null;
}

function applyMeta(op: Operation, meta: RouteMeta | undefined) {
	if (!meta) {
		return;
	}
	if (meta.kind === "validate") {
		op.inputs[meta.target] = meta.schema;
	} else if (meta.kind === "auth") {
		op.auth = authOf(meta);
	} else if (meta.kind === "idempotent") {
		op.idempotent = { required: meta.required };
	} else if (meta.kind === "describe") {
		op.description = { ...op.description, ...meta.description };
	}
}

/** Operations of every documented `/api/*` route, keyed `"<METHOD> <path>"`. */
export function collectOperations(
	// biome-ignore lint/suspicious/noExplicitAny: any Hono env
	app: Hono<any, any, any>,
	includeUnlisted: boolean
) {
	const operations = new Map<string, Operation>();
	const prefixes: PrefixAuth[] = [];
	const unlisted: string[] = [];
	const under = (prefix: string, path: string) =>
		path === prefix || path.startsWith(`${prefix}/`);
	for (const route of app.routes) {
		if (!route.path.startsWith("/api/")) {
			continue;
		}
		if (route.path.endsWith("/*")) {
			const meta = routeMetaOf(route.handler);
			const prefix = route.path.slice(0, -2);
			if (meta?.kind === "auth") {
				prefixes.push({ auth: authOf(meta), prefix });
			} else if (meta?.kind === "flag" && !(meta.listed || includeUnlisted)) {
				unlisted.push(prefix);
			}
			continue;
		}
		if (
			!METHODS.has(route.method) ||
			route.path.includes("*") ||
			unlisted.some((prefix) => under(prefix, route.path))
		) {
			continue;
		}
		const id = `${route.method} ${route.path}`;
		let op = operations.get(id);
		if (!op) {
			op = {
				auth: inheritedAuth(prefixes, route.path),
				description: {},
				idempotent: null,
				inputs: {},
			};
			operations.set(id, op);
		}
		applyMeta(op, routeMetaOf(route.handler));
	}
	return operations;
}

/** Build the OpenAPI document for `app` (call once, it walks every route). */
export function generateOpenApi(
	// biome-ignore lint/suspicious/noExplicitAny: any Hono env
	app: Hono<any, any, any>,
	info: { title: string; version: string; description?: string },
	options: { includeUnlisted?: boolean } = {}
) {
	const operations = collectOperations(app, options.includeUnlisted ?? false);

	const paths: Record<string, Record<string, unknown>> = {};
	const sortKey = (id: string) => {
		const [method = "", path = ""] = id.split(" ");
		return `${path} ${method}`;
	};
	const sorted = [...operations].sort(([a], [b]) =>
		sortKey(a).localeCompare(sortKey(b))
	);
	// operationIds must be unique; aliases such as `/events:batch` and
	// `/events/batch` sanitize to the same id, so later ones get a suffix.
	const operationIds = new Set<string>();
	for (const [id, op] of sorted) {
		const [method = "GET", path = "/"] = id.split(" ");
		const key = toOpenApiPath(path);
		const operation = buildOperation(path, method.toLowerCase(), op);
		const base = String(operation.operationId);
		let operationId = base;
		for (let n = 2; operationIds.has(operationId); n += 1) {
			operationId = `${base}_${n}`;
		}
		operationIds.add(operationId);
		operation.operationId = operationId;
		paths[key] ??= {};
		paths[key][method.toLowerCase()] = operation;
	}
	// Better Auth endpoints the apps call (served outside the route table).
	for (const [path, ops] of Object.entries(AUTH_OPENAPI_PATHS)) {
		paths[path] = { ...ops, ...paths[path] };
	}

	const { paths: listed, schemas } = shareSchemas(paths);
	return {
		components: {
			schemas: { Error: ERROR_SCHEMA, ...schemas },
			securitySchemes: {
				bearer: {
					description:
						"Machine token (`Authorization: Bearer …`): JOBS_SECRET, CI_PATCH_SECRET, DISCORD_API_KEY, SUPPORT_RSS_TOKEN or the trade bot's signed token, depending on the route.",
					scheme: "bearer",
					type: "http",
				},
				gameServer: {
					description:
						"Game API v1 server token (`Authorization: Bearer gs_…`), issued per game server in /admin/servers.",
					scheme: "bearer",
					type: "http",
				},
				session: {
					description:
						"Better Auth session cookie (`hype.session_token`), set by Steam sign-in.",
					in: "cookie",
					name: "hype.session_token",
					type: "apiKey",
				},
			},
		},
		info,
		openapi: "3.1.0",
		paths: listed,
	};
}

/** The `info` block of /api/openapi.json and of the docs site's snapshot. */
export const API_INFO = {
	description:
		"Hype REST API. Errors: `{ error: { code, message, details? } }`. Mutations accept an `Idempotency-Key` header. See docs/CONVENTIONS.md.",
	title: "Hype API",
	version: "1.0.0",
} as const;

/**
 * Pinned Scalar bundle + its Subresource Integrity hash. The page is served on
 * the session-cookie origin, so the browser must refuse a tampered CDN copy;
 * `app.ts` allows exactly this script URL in the docs CSP. To upgrade:
 * `curl -s <url> | openssl dgst -sha384 -binary | openssl base64 -A`.
 */
export const SCALAR_SCRIPT = {
	integrity:
		"sha384-oEkoc1az841JnVNHUlVIJk9E6RuCErqIrOcTrBtrA1iiywZKR30BKLGfznQ3o71v",
	src: "https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.73.0/dist/browser/standalone.min.js",
} as const;

/** Minimal API reference page (Scalar from a pinned, integrity-checked CDN build). */
export const apiDocsHtml = (specUrl: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Hype API reference</title>
</head>
<body>
<script id="api-reference" data-url="${specUrl}"></script>
<script src="${SCALAR_SCRIPT.src}" integrity="${SCALAR_SCRIPT.integrity}" crossorigin="anonymous"></script>
</body>
</html>`;
