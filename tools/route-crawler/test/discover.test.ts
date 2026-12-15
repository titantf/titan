import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import {
	discoverApiRoutes,
	openApiGets,
	paramsOf,
	undocumentedGets,
} from "../src/api-routes";
import {
	apiLiterals,
	findMainApi,
	isGetRead,
	normaliseApiPath,
} from "../src/main-api";
import { discoverPages, GATED_PAGES, isProdGated, routeOf } from "../src/pages";
import { gitSource, memorySource } from "../src/source";

const GATE_LINE = /page\.tsx:\d+ \(/;

describe("page routes", () => {
	test("route groups drop out, dynamic segments stay", () => {
		expect(routeOf(join("(site)", "u", "[steamId]", "page.tsx"))).toEqual({
			group: "site",
			params: ["steamId"],
			route: "/u/[steamId]",
		});
		expect(routeOf("page.tsx")).toEqual({ group: "", params: [], route: "/" });
	});

	test("the production gate is recognised", () => {
		const gated =
			'export default function P() {\n\tif (process.env.NODE_ENV === "production") {\n\t\tnotFound();\n\t}\n}';
		expect(isProdGated(gated)).toBe(true);
		expect(isProdGated("export default function P() {}")).toBe(false);
	});

	test("every page.tsx is found, sorted, gate marked", () => {
		const source = memorySource({
			"app/(site)/a-preview/page.tsx":
				'if (process.env.NODE_ENV === "production") { notFound(); }',
			"app/(site)/servers/[slug]/page.tsx": "x",
			"app/(site)/servers/page.tsx": "x",
			"app/login/page.tsx": "x",
			"app/login/route.ts": "x",
			"other/page.tsx": "x",
		});
		const pages = discoverPages(source, "app");
		expect(pages.map((page) => page.route)).toEqual([
			"/a-preview",
			"/login",
			"/servers",
			"/servers/[slug]",
		]);
		expect(pages[0]?.prodGated).toBe(true);
		expect(pages[3]?.params).toEqual(["slug"]);
	});

	test("pages that are 404 by design carry their gate", () => {
		const source = memorySource({
			"app/(render)/render/worn/page.tsx": "x",
			"app/(site)/blog/new/page.tsx": "x",
			"app/(site)/blog/page.tsx": "x",
		});
		const pages = discoverPages(source, "app");
		expect(pages.map((page) => [page.route, page.gate?.kind])).toEqual([
			["/blog", undefined],
			["/blog/new", "staff"],
			["/render/worn", "query"],
		]);
		for (const gate of Object.values(GATED_PAGES)) {
			expect(gate.line).toMatch(GATE_LINE);
		}
	});
});

describe("main API call of a page", () => {
	test("template holes take the page param named in them", () => {
		// Source text of a template literal hole, as the page file holds it.
		const hole = (expression: string) => ["$", "{", expression, "}"].join("");
		expect(
			normaliseApiPath(`/api/guilds/${hole("encodeURIComponent(tag)")}?x=1`, [
				"tag",
			])
		).toBe("/api/guilds/{tag}");
		expect(
			normaliseApiPath(`/api/support/tickets/${hole("n")}`, ["number"])
		).toBe("/api/support/tickets/{number}");
	});

	test("a hole that names no page param stays a visible {?}", () => {
		const hole = (expression: string) => ["$", "{", expression, "}"].join("");
		// CollectionBook's read on /collection: `user` is a prop, not a param.
		expect(
			normaliseApiPath(
				`/api/inventory/collection/${hole("encodeURIComponent(user)")}`,
				[]
			)
		).toBe("/api/inventory/collection/{?}");
		expect(normaliseApiPath(`/api/x/${hole("a ? b : c")}?view=1`, ["id"])).toBe(
			"/api/x/{id}"
		);
	});

	test("view pings are skipped, repeats kept once", () => {
		const source = `apiGet("/api/blog/\${id}/view"); apiGet("/api/blog"); apiGet("/api/blog");`;
		expect(apiLiterals(source, ["id"])).toEqual(["/api/blog"]);
	});

	test("only GET reads count, never a POST, PUT, PATCH or DELETE target", () => {
		const source = [
			'api.post("/api/commerce/cart/items", body);',
			'await fetch("/api/core/setup/complete", { method: "POST" });',
			'const hud = "/api/hud/defaults";',
			"apiGetForPage<Item>(\n\t`/api/market/items/\u0024{ref}`\n);",
			'useCursorList({ path: "/api/market/posts" });',
			'fetch("/api/servers");',
		].join("\n");
		expect(apiLiterals(source, ["ref"])).toEqual([
			"/api/market/items/{ref}",
			"/api/market/posts",
			"/api/servers",
		]);
		expect(isGetRead('api.get("/api/a")', 8, 8)).toBe(true);
		expect(isGetRead('api.put("/api/a")', 8, 8)).toBe(false);
	});

	test("page first, then files beside it, then @/ imports", () => {
		const source = memorySource({
			"src/app/a/page.tsx": 'import { X } from "@/components/x";',
			"src/app/b/load.ts": 'export const load = () => apiGet("/api/beside");',
			"src/app/b/page.tsx": "x",
			"src/app/c/page.tsx": 'const read = apiGetPublic("/api/own");',
			"src/components/x.tsx": 'api.get("/api/imported")',
		});
		const main = (page: string, route?: string) =>
			findMainApi(source, `src/app/${page}/page.tsx`, [], "src", route);
		expect(main("a")).toBe("/api/imported");
		expect(main("b")).toBe("/api/beside");
		expect(main("c")).toBe("/api/own");
		expect(main("c", "/search")).toBe("/api/core/search?q=titan");
		expect(main("a", "/collection")).toBe("/api/inventory/collection/me");
		expect(main("a", "/drops")).toBe("/api/items/drops");
	});
});

describe("API routes", () => {
	test("GETs of the OpenAPI document and the undocumented list, once each", () => {
		expect(
			openApiGets({
				paths: { "/api/a": { get: {} }, "/api/b": { post: {} } },
			})
		).toEqual(["/api/a"]);
		expect(
			undocumentedGets(["GET /api/x/{id}", "DELETE /api/x/{id}", "junk"])
		).toEqual(["/api/x/{id}"]);
		expect(paramsOf("/api/a/{id}/b/{n}")).toEqual(["id", "n"]);
		const source = memorySource({
			"hidden.json": JSON.stringify(["GET /api/a", "GET /api/z/{id}"]),
			"openapi.json": JSON.stringify({
				paths: {
					"/api/a": { get: {} },
					"/api/f/{steamId}/{kind}": {
						get: {
							parameters: [
								{ in: "path", name: "steamId", schema: { type: "string" } },
								{
									in: "path",
									name: "kind",
									schema: { enum: ["followers", "following"] },
								},
							],
						},
					},
					"/api/m": { get: { security: [{ session: [] }] } },
				},
			}),
		});
		const routes = discoverApiRoutes(source, "openapi.json", "hidden.json");
		expect(routes.map((route) => [route.path, route.undocumented])).toEqual([
			["/api/a", false],
			["/api/f/{steamId}/{kind}", false],
			["/api/m", false],
			["/api/z/{id}", true],
		]);
		expect(routes[1]?.enums).toEqual({ kind: ["followers", "following"] });
		expect(routes[2]?.auth).toEqual(["session"]);
	});
});

describe("code source", () => {
	test("a git ref is read, not the working tree", () => {
		const repo = join(import.meta.dir, "..", "..", "..");
		const source = gitSource(repo, "HEAD");
		expect(source.label).toStartWith("HEAD (");
		expect(source.read("package.json")).toContain('"name"');
		expect(source.read("no/such/file.ts")).toBeNull();
		expect(source.files("apps/web/src/app").length).toBeGreaterThan(0);
	});
});
