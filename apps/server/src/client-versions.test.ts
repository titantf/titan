// Client compatibility surface used by the native app and the extension.
import { afterAll, describe, expect, test } from "bun:test";
import { CLIENT_HEADER, MIN_CLIENT_VERSIONS } from "@hype/contracts/client";
import { SERVER_TEST_DB_URL } from "./testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose } = await import("@hype/db");
const { createApp } = await import("./app");
const { ENV } = await import("./env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

afterAll(async () => {
	await mongoose.disconnect();
});

describe("GET /api/client-versions", () => {
	test("returns the minimum supported build per client, publicly cacheable", async () => {
		const res = await app.request("/api/client-versions");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
		expect(await res.json()).toEqual({ minimum: { ...MIN_CLIENT_VERSIONS } });
	});

	test("is listed in the OpenAPI document", async () => {
		const res = await app.request("/api/openapi.json");
		const spec = (await res.json()) as { paths: Record<string, unknown> };
		expect(Object.keys(spec.paths)).toContain("/api/client-versions");
	});
});

describe("X-Hype-Client header", () => {
	test("is allowed by CORS preflight for trusted origins", async () => {
		const res = await app.request("/api/core/me", {
			headers: {
				"access-control-request-headers": CLIENT_HEADER.toLowerCase(),
				"access-control-request-method": "GET",
				origin: ORIGIN,
			},
			method: "OPTIONS",
		});
		expect(res.status).toBeLessThan(300);
		expect(
			(res.headers.get("access-control-allow-headers") ?? "").toLowerCase()
		).toContain(CLIENT_HEADER.toLowerCase());
	});

	test("does not affect normal requests", async () => {
		const res = await app.request("/api/client-versions", {
			headers: { [CLIENT_HEADER]: "native/0.0.1" },
		});
		expect(res.status).toBe(200);
	});
});
