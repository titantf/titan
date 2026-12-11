// The OpenAPI document leaves out routes behind a flag that is off by default
// (a hidden feature is not listed before it ships) and lists routes behind a
// flag that is on by default; tests that probe every route can still ask for
// the hidden ones.
import { describe, expect, test } from "bun:test";
import { FEATURE_FLAGS } from "@hype/contracts/flag-registry";
import { Hono } from "hono";

import { testDbUrl } from "../services/commerce/test-helpers";
import type { AppEnv } from "./http";

// The flag service connects to DATABASE_URL on import; nothing is read here.
process.env.DATABASE_URL = testDbUrl("openapi-flags");
process.env.JOBS_ENABLED = "false";
const { requireFlag } = await import("./flags");
const { API_INFO, generateOpenApi } = await import("./openapi");
const { fortuneRoutes } = await import("../routes/fortune");

const hidden = new Hono<AppEnv>()
	.use(requireFlag("fortune"))
	.get("/", (c) => c.json({}))
	.post("/move", (c) => c.json({}));
const shown = new Hono<AppEnv>()
	.use(requireFlag("wardrobe"))
	.get("/", (c) => c.json({}));
const app = new Hono<AppEnv>()
	.route("/api/hidden", hidden)
	.route("/api/shown", shown)
	.route("/api/fortune", fortuneRoutes);

const pathsOf = (includeUnlisted?: boolean) =>
	Object.keys(generateOpenApi(app, API_INFO, { includeUnlisted }).paths);

describe("routes behind a flag in the OpenAPI document", () => {
	test("the flags used here have the defaults the test relies on", () => {
		expect(FEATURE_FLAGS.fortune.default).toBe(false);
		expect(FEATURE_FLAGS.wardrobe.default).toBe(true);
	});

	test("a flag that is off by default hides its routes", () => {
		const paths = pathsOf();
		expect(paths).toContain("/api/shown");
		expect(paths).not.toContain("/api/hidden");
		expect(paths).not.toContain("/api/hidden/move");
		expect(paths.filter((p) => p.startsWith("/api/fortune"))).toEqual([]);
	});

	test("includeUnlisted lists them with their gates", () => {
		const doc = generateOpenApi(app, API_INFO, { includeUnlisted: true });
		const paths = Object.keys(doc.paths);
		expect(paths).toContain("/api/hidden");
		expect(paths).toContain("/api/hidden/move");
		expect(paths).toContain("/api/fortune/spin");
		const spin = doc.paths["/api/fortune/spin"]?.post as Record<
			string,
			unknown
		>;
		expect(spin["x-required-role"]).toBe("user");
	});
});
