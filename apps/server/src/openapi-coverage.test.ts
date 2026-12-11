// API contract ratchets (docs/CONVENTIONS.md "Contracts & OpenAPI", "Errors",
// "HTTP API shape"):
//  - every operation in /api/openapi.json documents its 2xx body with
//    `describe({ response })`, except the reviewed backlog in
//    openapi-undocumented.json — a new route must be described, and a route
//    that gets described must leave the list (so it only shrinks);
//  - the external surfaces CONVENTIONS names are always described;
//  - a handler that answers 201 documents `describe({ status: 201 })`;
//  - routes never collapse a domain error into a generic `conflict("…")`, and
//    never spread a Mongoose document (`toObject()`) into JSON.
// Regenerate the backlog after describing routes:
//   UPDATE_OPENAPI_BACKLOG=1 bun test src/openapi-coverage.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "./testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { createApp } = await import("./app");
const { mongoose } = await import("@hype/db");

afterAll(async () => {
	await mongoose.connection.asPromise();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

interface Operation {
	responses: Record<
		string,
		{ content?: Record<string, { schema?: Record<string, unknown> }> }
	>;
}

const spec = (await (
	await createApp().request("/api/openapi.json")
).json()) as {
	paths: Record<string, Record<string, Operation>>;
};

const BACKLOG_FILE = join(import.meta.dir, "openapi-undocumented.json");

const described = (op: Operation) =>
	Object.entries(op.responses).some(
		([status, r]) =>
			status.startsWith("2") &&
			Object.values(r.content ?? {}).some(
				(c) => Object.keys(c.schema ?? {}).length > 0
			)
	);

const operations = Object.entries(spec.paths).flatMap(([path, ops]) =>
	Object.entries(ops).map(([method, op]) => ({
		key: `${method.toUpperCase()} ${path}`,
		op,
	}))
);
const undocumented = operations
	.filter((o) => !described(o.op))
	.map((o) => o.key)
	.sort();

/** External surfaces (CONVENTIONS "Contracts & OpenAPI") — always described. */
const EXTERNAL = [
	"POST /api/admin/discord/updates",
	"GET /api/admin/discord/channels",
	"POST /api/admin/discord/announce",
	"POST /api/servers/version/ci",
	"GET /api/core/me",
	"GET /api/core/notifications",
	"GET /api/core/notifications/summary",
	"POST /api/core/notifications/read",
];

describe("OpenAPI response coverage", () => {
	test("new routes describe their response; described routes leave the backlog", () => {
		if (process.env.UPDATE_OPENAPI_BACKLOG) {
			writeFileSync(
				BACKLOG_FILE,
				`${JSON.stringify(undocumented, null, "\t")}\n`
			);
		}
		const backlog = new Set<string>(
			JSON.parse(readFileSync(BACKLOG_FILE, "utf8"))
		);
		const current = new Set(undocumented);
		const added = undocumented.filter((k) => !backlog.has(k));
		const fixed = [...backlog].filter((k) => !current.has(k)).sort();
		expect({ added, fixed }).toEqual({ added: [], fixed: [] });
		// The backlog only shrinks.
		expect(backlog.size).toBeLessThanOrEqual(506);
	});

	test("external surfaces are described", () => {
		const missing = EXTERNAL.filter((k) => undocumented.includes(k));
		expect(missing).toEqual([]);
	});
});

const ROUTES_DIR = join(import.meta.dir, "routes");

function routeFiles(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			return routeFiles(path);
		}
		return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [path] : [];
	});
}

const ROUTE_RE =
	/(?:\n[ \t]*|\b\w*Routes)\.(?<method>get|post|put|patch|delete|all)\(\s*"(?<path>[^"]*)"/gu;
const RETURNS_201_RE = /[,?:]\s*201\s*[):]/u;
const DOCUMENTS_201_RE = /status:\s*201/u;
const GENERIC_CONFLICT_RE = /\bconflict\(\s*"/u;
const TO_OBJECT_RE = /c\.json\(\s*[\w.]+\.toObject\(\)/u;

const FILES = routeFiles(ROUTES_DIR).map((path) => ({
	name: relative(ROUTES_DIR, path),
	source: readFileSync(path, "utf8"),
}));

function routeChunks(source: string) {
	const starts = [...source.matchAll(ROUTE_RE)];
	return starts.map((m, i) => ({
		chunk: source.slice(m.index, starts[i + 1]?.index ?? source.length),
		route: `${m[1]?.toUpperCase()} ${m[2]}`,
	}));
}

describe("route source rules", () => {
	test("a route that answers 201 documents describe({ status: 201 })", () => {
		const offenders = FILES.flatMap(({ name, source }) =>
			routeChunks(source)
				.filter(
					({ chunk }) =>
						RETURNS_201_RE.test(chunk) && !DOCUMENTS_201_RE.test(chunk)
				)
				.map(({ route }) => `${name}: ${route}`)
		);
		expect(offenders).toEqual([]);
	});

	test('no generic conflict("…") — throw a specific code (USERNAME_TAKEN, SLUG_TAKEN…)', () => {
		const offenders = FILES.filter(({ source }) =>
			GENERIC_CONFLICT_RE.test(source)
		).map((f) => f.name);
		expect(offenders).toEqual([]);
	});

	test("no Mongoose documents spread into JSON (toObject())", () => {
		const offenders = FILES.filter(({ source }) =>
			TO_OBJECT_RE.test(source)
		).map((f) => f.name);
		expect(offenders).toEqual([]);
	});
});
