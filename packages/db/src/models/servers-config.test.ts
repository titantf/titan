// The FastDL base URL the server list and map pages link downloads to when no
// servers_config document overrides it: the zeus bucket (docs/ops/fastdl.md),
// never the NFO host that was shut down.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ServersConfigModel } from "./servers";

const ZEUS_MAPS = "https://zeus.titan.tf/tf/maps";
const DEAD_HOST = ["nfoservers", "com"].join(".");

/** Every model source file (tests left out). */
const modelSources = (): string[] =>
	readdirSync(import.meta.dir, { recursive: true, withFileTypes: true })
		.filter(
			(entry) =>
				entry.isFile() &&
				entry.name.endsWith(".ts") &&
				!entry.name.endsWith(".test.ts")
		)
		.map((entry) => join(entry.parentPath, entry.name));

describe("servers config", () => {
	test("FastDL defaults to the zeus bucket", () => {
		expect(new ServersConfigModel({}).fastDlBaseUrl).toBe(ZEUS_MAPS);
	});

	test("no model keeps the old NFO host as a default", () => {
		const stale = modelSources().filter((file) =>
			readFileSync(file, "utf8").includes(DEAD_HOST)
		);
		expect(stale).toEqual([]);
	});
});
