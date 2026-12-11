/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { ActivityItem } from "@hype/contracts/core";

import { DESCRIBED_ACTIVITY_TYPES, describeActivity } from "./activity-text";

const item = (
	type: string,
	payload: Record<string, unknown> = {},
	extra: Partial<ActivityItem> = {}
): ActivityItem => ({
	actor: null,
	createdAt: "2026-01-01T00:00:00.000Z",
	id: "a1",
	payload,
	type,
	...extra,
});

describe("describeActivity", () => {
	test("daily raid reads as a sentence, not the type key", () => {
		expect(
			describeActivity(
				item("events.daily_raid", { gamemode: "MvM", href: "/raids" })
			)
		).toEqual({ href: "/raids", text: "Daily raid started (MvM)" });
	});

	test("community challenge started names the challenge", () => {
		expect(
			describeActivity(
				item("challenges.community.started", { goal: 10, name: "Tanks" })
			)?.text
		).toBe("Community challenge started: Tanks");
	});

	test("unknown types are hidden unless the payload carries copy", () => {
		expect(describeActivity(item("internal.thing"))).toBeNull();
		expect(
			describeActivity(item("internal.thing", { title: "Hello" }))?.text
		).toBe("Hello");
	});

	test("pots are formatted as credits and links stay same-site", () => {
		expect(
			describeActivity(
				item("casino.safe.unlocked", { number: 3, pot: 123_456 })
			)
		).toEqual({
			href: "/arcade/breakthesafe",
			text: "Cracked safe #3 ($1,234.56 pot)",
		});
		expect(
			describeActivity(
				item(
					"forum.thread",
					{ href: "//evil.example", title: "Hi" },
					{
						refId: "abc",
					}
				)
			)?.href
		).toBe("/forum/thread/abc");
	});
});

const CREATE = /ActivityModel\.create\((?<body>[\s\S]*?)\{\s*session/gu;
const TYPE = /\btype:\s*"(?<type>[a-z_.]+)"/gu;
const CASINO = /ACTIVITY_TYPES = \{(?<body>[\s\S]*?)\}/u;
const VALUE = /:\s*"(?<type>[a-z_.]+)"/gu;
/** Every activity type the API writes has feed copy (no raw keys on Home). */
describe("server activity types", () => {
	const SERVICES = join(import.meta.dir, "../../../server/src/services");
	const walk = (dir: string, out: string[] = []): string[] => {
		for (const name of readdirSync(dir)) {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) {
				walk(path, out);
			} else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) {
				out.push(path);
			}
		}
		return out;
	};

	test("are all described", () => {
		const types = new Set<string>();
		for (const file of walk(SERVICES)) {
			const source = readFileSync(file, "utf8");
			for (const [, body = ""] of source.matchAll(CREATE)) {
				for (const [, type = ""] of body.matchAll(TYPE)) {
					types.add(type);
				}
			}
			const casino = CASINO.exec(source)?.[1];
			if (casino) {
				for (const [, type = ""] of casino.matchAll(VALUE)) {
					types.add(type);
				}
			}
		}
		expect(types.size).toBeGreaterThan(10);
		const missing = [...types].filter(
			(t) => !DESCRIBED_ACTIVITY_TYPES.includes(t)
		);
		expect(missing).toEqual([]);
	});
});
