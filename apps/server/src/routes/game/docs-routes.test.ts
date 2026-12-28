// The Game API v1 route table vs its documentation (contract-docs-route-drift):
// every live /api/game/v1 route is named in docs/game (ARCHITECTURE.md, API.md,
// docs/game/api/*), every documented route exists, every POST documents its
// request body in /api/openapi.json, and the GET routes that are allowed to
// mint something (CONVENTIONS → Idempotency) stay exactly the listed ones.
import { beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { App } from "../../app";
import { setupGameTests } from "../../services/game/testing/setup";

const BASE = "/api/game/v1";
const REPO = join(import.meta.dir, "..", "..", "..", "..", "..");

const QUERY_RE = /\?.*$/;
const TRAILING_STAR_RE = /\*$/;
const OPENAPI_PARAM_RE = /\{\w+\}/g;
const HONO_PARAM_RE = /:[A-Za-z0-9]+/g;
const DOC_ROUTE_RE = /`(GET|POST|PUT|PATCH|DELETE) (\/[^`\s]*)`/g;
const ELSEWHERE_RE = /^(GET|POST) \/(public\/|healthz$|rank$)/;

let spec: { paths: Record<string, Record<string, Record<string, unknown>>> };

beforeAll(async () => {
	const app: App = await setupGameTests();
	const res = await app.request("/api/openapi.json");
	expect(res.status).toBe(200);
	spec = (await res.json()) as typeof spec;
}, 120_000);

/** `/players/{steamId64}/x?y` and `/players/:id/x` → `/players/:param/x`. */
const norm = (route: string) =>
	route
		.replace(QUERY_RE, "")
		// `GET /players/:id/inventory*` names a family of routes: its root.
		.replace(TRAILING_STAR_RE, "")
		.replace(OPENAPI_PARAM_RE, ":param")
		.replace(HONO_PARAM_RE, ":param");

function liveRoutes(): Map<string, string> {
	const live = new Map<string, string>();
	for (const [path, ops] of Object.entries(spec.paths)) {
		if (!path.startsWith(BASE)) {
			continue;
		}
		for (const method of Object.keys(ops)) {
			const route = `${method.toUpperCase()} ${path.slice(BASE.length)}`;
			live.set(norm(route), route);
		}
	}
	return live;
}

function documentedRoutes(): Set<string> {
	const dir = join(REPO, "docs/game");
	const files = [
		join(dir, "ARCHITECTURE.md"),
		join(dir, "API.md"),
		...readdirSync(join(dir, "api")).map((f) => join(dir, "api", f)),
	];
	const out = new Set<string>();
	for (const file of files) {
		const text = readFileSync(file, "utf8");
		for (const m of text.matchAll(DOC_ROUTE_RE)) {
			let path = m[2] as string;
			if (path.startsWith(BASE)) {
				path = path.slice(BASE.length);
			} else if (path.startsWith("/api/")) {
				continue;
			}
			out.add(norm(`${m[1]} ${path}`));
		}
	}
	return out;
}

describe("Game API v1 docs vs live routes", () => {
	test("every live /api/game/v1 route is documented in docs/game", () => {
		const documented = documentedRoutes();
		const missing = [...liveRoutes()]
			.filter(([n]) => !documented.has(n))
			.map(([, route]) => route)
			.sort();
		expect(missing).toEqual([]);
	});

	test("every documented server route exists", () => {
		const live = liveRoutes();
		// Relative paths in docs/game that are not /api/game/v1 routes: the
		// public MOTD exchange and the legacy aliases (§8) are mounted elsewhere.
		const dead = [...documentedRoutes()]
			.filter((d) => !(live.has(d) || ELSEWHERE_RE.test(d)))
			.sort();
		expect(dead).toEqual([]);
	});

	test("every POST game route documents its request body in OpenAPI", () => {
		const noBody = Object.entries(spec.paths)
			.filter(([p]) => p.startsWith(BASE) && !p.includes("/admin/"))
			.flatMap(([p, ops]) =>
				Object.entries(ops)
					.filter(([m, op]) => m === "post" && !op.requestBody)
					.map(([m]) => `${m.toUpperCase()} ${p}`)
			);
		// It asks for everybody on the calling server, so it takes no body.
		expect(noBody).toEqual([`POST ${BASE}/party/check`]);
	});

	test("the batch and revs bodies are the contract schemas", () => {
		const propsOf = (path: string) => {
			const body = spec.paths[`${BASE}${path}`]?.post?.requestBody as
				| { content: Record<string, { schema: { properties?: object } }> }
				| undefined;
			return Object.keys(
				body?.content["application/json"]?.schema.properties ?? {}
			).sort();
		};
		for (const path of ["/events:batch", "/events/batch"]) {
			expect(propsOf(path)).toEqual(["events", "lane", "server"]);
		}
		for (const path of ["/players:revs", "/players/revs"]) {
			expect(propsOf(path)).toEqual(["steamIds"]);
		}
	});

	test("GET routes that mint state are exactly the ones CONVENTIONS lists", () => {
		const conventions = readFileSync(join(REPO, "docs/CONVENTIONS.md"), "utf8");
		// The only GETs under /api/game/v1 that create rows (titan-api's HTTP
		// natives are read-only): the RCON claim and the one-time MOTD link.
		for (const path of ["/rcon", "/players/{steamId64}/motd-link"]) {
			expect(spec.paths[`${BASE}${path}`]?.get).toBeDefined();
			expect(conventions).toContain(
				`GET ${BASE}${path.replace("{steamId64}", ":steamId64")}`
			);
		}
	});
});
