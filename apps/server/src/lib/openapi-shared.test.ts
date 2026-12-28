// What `describe()` adds to the OpenAPI document: a response schema with an id
// is written once, in `components.schemas`, and every route points to it; the
// query of a route that reads it itself is listed like a checked one.
import { expect, test } from "bun:test";
import { HUB_FACETS } from "@hype/contracts/contracts-hub-view";
import { HubQuerySchema } from "@hype/contracts/contracts-hub-view-schema";
import { Hono } from "hono";
import { z } from "zod";

import { API_INFO, generateOpenApi } from "./openapi";
import { describe } from "./route-meta";

test("a schema with an id is shared by the routes that answer it", () => {
	const look = z.object({ page: z.string() }).meta({ id: "TestLook" });
	const worn = z.object({ look }).meta({ id: "TestWorn" });
	const app = new Hono()
		.get("/api/one", describe({ response: worn }), (c) => c.json({}))
		.get("/api/two", describe({ response: z.array(look) }), (c) => c.json([]));

	const doc = generateOpenApi(app, API_INFO);
	const text = JSON.stringify(doc);

	expect(doc.components.schemas).toMatchObject({
		TestLook: { properties: { page: { type: "string" } }, type: "object" },
		TestWorn: {
			properties: { look: { $ref: "#/components/schemas/TestLook" } },
		},
	});
	expect(doc.components.schemas.Error).toMatchObject({
		properties: { error: { properties: { requestId: { type: "string" } } } },
	});
	expect(JSON.stringify(doc.paths)).toContain(
		'"items":{"$ref":"#/components/schemas/TestLook"}'
	);
	expect(text).not.toContain("$defs");
});

test("the query of a route that reads it itself is listed", () => {
	const app = new Hono().get(
		"/api/hub",
		describe({ query: HubQuerySchema }),
		(c) => c.json({})
	);
	const operation = generateOpenApi(app, API_INFO).paths["/api/hub"]?.get as {
		parameters: { in: string; name: string; required: boolean }[];
	};
	const { parameters } = operation;
	expect(parameters.map(({ name }) => name).sort()).toEqual(
		[...HUB_FACETS, "layout", "q", "sort", "use"].sort()
	);
	for (const field of parameters) {
		expect(field).toMatchObject({ in: "query", required: false });
	}
});
