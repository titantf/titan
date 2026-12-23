// Every Polar request carries the pinned API version (#733): the real SDK,
// pointed at a local server, sends `Polar-Version` on reads and writes and
// keeps the request body, and no code makes a Polar client or calls the
// Polar API anywhere but createPolarClient.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { serve, spawnSync } from "bun";

import { createPolarClient, POLAR_API_VERSION, polarSandbox } from "./payments";

interface Seen {
	body: string;
	method: string;
	version: string | null;
}

const seen: Seen[] = [];
let server: ReturnType<typeof serve>;
let serverURL = "";

beforeAll(() => {
	server = serve({
		fetch: async (req) => {
			seen.push({
				body: await req.text(),
				method: req.method,
				version: req.headers.get("Polar-Version"),
			});
			if (req.method === "GET") {
				return Response.json({
					items: [],
					pagination: { max_page: 1, total_count: 0 },
				});
			}
			return Response.json(
				{ detail: "Not found", error: "ResourceNotFound" },
				{ status: 404 }
			);
		},
		hostname: "127.0.0.1",
		port: 0,
	});
	serverURL = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
	server.stop(true);
});

const polar = () =>
	createPolarClient(
		{ POLAR_ACCESS_TOKEN: "test-only", POLAR_SERVER: "sandbox" },
		serverURL
	);

/** A Polar client or a direct Polar API call outside createPolarClient. */
const BYPASS =
	/new Polar\(|createPolar(?:Core)?\(|api\.polar\.sh|sandbox-api\.polar\.sh/;

describe("Polar API version pin", () => {
	test("is 2026-10", () => {
		expect(POLAR_API_VERSION).toBe("2026-10");
	});

	test("a read sends Polar-Version", async () => {
		seen.length = 0;
		const found: string[] = [];
		for await (const sub of polar().subscriptions.iterList({
			active: true,
			limit: 1,
		})) {
			found.push(sub.id);
		}
		expect(found).toEqual([]);
		expect(seen).toEqual([
			{ body: "", method: "GET", version: POLAR_API_VERSION },
		]);
	});

	test("a write sends Polar-Version and keeps its body", async () => {
		seen.length = 0;
		await expect(
			polar().subscriptions.update("sub_1", { cancel_at_period_end: true })
		).rejects.toMatchObject({ name: "ResourceNotFound" });
		expect(seen).toHaveLength(1);
		expect(seen[0]?.method).toBe("PATCH");
		expect(seen[0]?.version).toBe(POLAR_API_VERSION);
		expect(JSON.parse(seen[0]?.body ?? "")).toMatchObject({
			cancel_at_period_end: true,
		});
	});

	test("a plain sandbox call sends Polar-Version, its token and its body", async () => {
		const sent: Request[] = [];
		const answer = await polarSandbox<{ id: string }>({
			body: { amount: 1 },
			fetcher: (input) => {
				sent.push(input as Request);
				return Promise.resolve(Response.json({ id: "re_1" }));
			},
			method: "POST",
			path: "/refunds/",
			token: "test-only",
		});
		expect(answer).toEqual({ id: "re_1" });
		expect(sent).toHaveLength(1);
		expect(new URL(sent[0]?.url ?? "").pathname).toBe("/v1/refunds/");
		expect(sent[0]?.headers.get("Polar-Version")).toBe(POLAR_API_VERSION);
		expect(sent[0]?.headers.get("authorization")).toBe("Bearer test-only");
		expect(await sent[0]?.json()).toEqual({ amount: 1 });
	});
});

describe("no Polar call skips the pin", () => {
	const ROOT = join(import.meta.dir, "../../../..");
	const SELF = [
		"packages/auth/src/lib/payments.ts",
		"packages/auth/src/lib/payments.test.ts",
	];
	const files = new TextDecoder()
		.decode(
			spawnSync(
				["git", "ls-files", "*.ts", "*.tsx", "*.mts", "*.js", "*.mjs"],
				{ cwd: ROOT }
			).stdout
		)
		.split("\n")
		.filter((p) => p && !SELF.includes(p));

	test("the repo's source files are listed", () => {
		expect(files.length).toBeGreaterThan(100);
	});

	test("only createPolarClient makes an SDK client or calls api.polar.sh", () => {
		const bypass = files.filter((p) =>
			BYPASS.test(readFileSync(join(ROOT, p), "utf8"))
		);
		expect(bypass).toEqual([]);
	});
});
