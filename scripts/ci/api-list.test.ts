import { describe, expect, test } from "bun:test";
import {
	type ApiFile,
	apiListMessage,
	fieldsOf,
	listedRoutes,
	missingInList,
	routesOf,
	touchesApi,
} from "./api-list";

// As in apps/fumadocs/openapi.json: a short path on one line, a long one not.
const LIST = `{
	"paths": {
		"/api/pets/": {"get":{"tags":["pets"],"properties":{"name": {"type":"string"}}}},
		"/api/pets/{id}": {
			"get": {"properties":{"level": {"type":"number"},"food": {"type":"string"}}},
			"delete": {"tags":["pets"]}
		}
	}
}
`;
const ROUTES = "apps/server/src/routes/pets.ts";
const SCHEMAS = "packages/contracts/src/pets.ts";

const routeFile = (...calls: string[]) =>
	calls.map((call) => `routes.${call}, describe({ tags }), run);`).join("\n");
const schemaFile = (...names: string[]) =>
	names.map((name) => `\t${name}: z.string(),`).join("\n");
const change = (path: string, before: string, after: string): ApiFile => ({
	after,
	before,
	path,
});

const OLD_ROUTES = routeFile('get(\n\t"/"', 'get("/:id"');
const OLD_FIELDS = schemaFile("name", "level", "food");

describe("the API list before a push", () => {
	test("only code that can change the API is looked at", () => {
		expect(touchesApi(ROUTES)).toBe(true);
		expect(touchesApi(SCHEMAS)).toBe(true);
		expect(touchesApi("apps/server/src/routes/pets.test.ts")).toBe(false);
		expect(touchesApi("apps/web/src/pets.ts")).toBe(false);
	});

	test("reads the routes of a file and of the list", () => {
		expect([...routesOf(OLD_ROUTES)]).toEqual(["GET /", "GET /:id"]);
		expect(routesOf('cache.get("/x")').size).toBe(0);
		expect(listedRoutes(LIST)).toEqual([
			"GET /api/pets",
			"GET /api/pets/:",
			"DELETE /api/pets/:",
		]);
	});

	test("reads the fields of a file, not its comments", () => {
		expect([
			...fieldsOf("// a: z.string()\n\tb: z\n\t\t.int(),\n\tc: petSchema,"),
		]).toEqual([
			["b", 1],
			["c", 1],
		]);
		// On one line or on more: the same fields, and `response` is none.
		expect([
			...fieldsOf("response: z.object({ b: z.int(), c: petSchema }),").keys(),
		]).toEqual(["b", "c"]);
	});

	test("names a new route, and not one that is in the list", () => {
		const after = routeFile('get("/:petId"', 'post("/:id/feed"');
		expect(missingInList([change(ROUTES, OLD_ROUTES, after)], LIST)).toEqual([
			"new POST /:id/feed",
		]);
	});

	test("names a new field only beside fields that are in the list", () => {
		const after = schemaFile("name", "level", "food", "mood");
		expect(missingInList([change(SCHEMAS, OLD_FIELDS, after)], LIST)).toEqual([
			`field mood (${SCHEMAS})`,
		]);
		const inside = schemaFile("queue", "retries", "worker");
		const more = schemaFile("queue", "retries", "worker", "mood");
		expect(missingInList([change(SCHEMAS, inside, more)], LIST)).toEqual([]);
	});

	// 28 Dec: `wrapped` and `tool` were in the list for other routes, so the
	// push went through and main was red.
	test("a field that another route has too needs its own place in the list", () => {
		const after = `${OLD_FIELDS}\n${schemaFile("food")}`;
		const more = LIST.replace(
			`"level": {"type":"number"}`,
			`"level": {"type":"number"},"food": {"type":"string"}`
		);
		const files = [change(SCHEMAS, OLD_FIELDS, after)];
		expect(missingInList(files, LIST)).toEqual([`field food (${SCHEMAS})`]);
		expect(missingInList(files, more, LIST)).toEqual([]);
	});

	test("a filter that arrives in a new file is seen, a moved one is not new", () => {
		const list = LIST.replace(
			`"tags":["pets"],"properties"`,
			`"parameters":[{"in":"query","name":"mood"}],"properties"`
		);
		const old = schemaFile("name", "level", "food", "mood");
		const moved = change("apps/server/src/routes/pets-query.ts", "", old);
		const gone = change(ROUTES, old, "");
		expect(missingInList([gone, moved], list)).toEqual([]);
		const grown = { ...moved, after: `${old}\n${schemaFile("tool")}` };
		expect(missingInList([gone, grown], list)).toEqual([
			`field tool (${moved.path})`,
		]);
	});

	test("the push stops, unless the message says it is on purpose", () => {
		const files = [change(ROUTES, OLD_ROUTES, routeFile('post("/:id/feed"'))];
		expect(apiListMessage(files, LIST, "feat: feed a pet")).toContain(
			"new POST /:id/feed"
		);
		expect(
			apiListMessage(files, LIST, "feat: feed\n\nAPI list: unchanged\n")
		).toBe("");
		expect(apiListMessage([], LIST, "")).toBe("");
		expect(apiListMessage(files, "", "")).toBe("");
	});
});
