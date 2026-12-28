import { describe, expect, test } from "bun:test";

import {
	bucketLabels,
	bucketOf,
	mergedServers,
	sessionServer,
} from "./profile-analysis";

describe("profile analysis buckets follow the viewer's zone", () => {
	// 20:30 on Monday in London, already Tuesday 04:30 in Singapore.
	const at = new Date("2026-12-21T20:30:00Z");

	test("hour, day and weekday of a moment", () => {
		expect(bucketOf("day", at)).toBe("20:00");
		expect(bucketOf("day", at, "Asia/Singapore")).toBe("04:00");
		expect(bucketOf("week", at)).toBe("2026-12-21");
		expect(bucketOf("week", at, "Asia/Singapore")).toBe("2026-12-22");
		expect(bucketOf("all", at)).toBe("Monday");
		expect(bucketOf("all", at, "Asia/Singapore")).toBe("Tuesday");
	});

	test("the week ends on the viewer's today", () => {
		expect(bucketLabels("week", at).at(-1)).toBe("2026-12-21");
		const days = bucketLabels("week", at, "Asia/Singapore");
		expect(days).toHaveLength(7);
		expect(days[0]).toBe("2026-12-16");
		expect(days.at(-1)).toBe("2026-12-22");
	});
});

describe("favourite servers", () => {
	test("a server that changed address is one row", () => {
		const row = (ip: string, server: string, sessions: number) => ({
			ip,
			seconds: sessions * 60,
			server,
			sessions,
		});
		expect(
			mergedServers([
				row("a:1", "[SG] MvM", 200),
				row("b:1", "[SG] Orange", 198),
				row("b:2", "[SG] Orange", 155),
			])
		).toEqual([
			{ ip: "b:1", seconds: 21_180, server: "[SG] Orange", sessions: 353 },
			row("a:1", "[SG] MvM", 200),
		]);
	});
});

describe("the server of a session", () => {
	const ip = "mvm.titan.tf:27015";
	const names = new Map([
		[ip, { alias: "", hostname: "titan.tf MY | MvM", ip, place: "MY" }],
	]);

	test("keeps the place it had when the session was played", () => {
		expect(sessionServer(names, ip, "titan.tf HK | MvM")).toBe("[HK] MvM");
		expect(sessionServer(names, ip, "titan.tf MY | MvM")).toBe("[MY] MvM");
	});

	test("a name without a place takes the one the registry knows", () => {
		expect(sessionServer(names, ip, "MvM")).toBe("[MY] MvM");
		expect(sessionServer(names, ip, ip)).toBe("[MY] MvM");
		expect(sessionServer(names, ip, "")).toBe("Unknown");
	});

	test("a place in front of an old name reads like the others", () => {
		const gone = "192.0.2.7:27015";
		expect(sessionServer(names, gone, "SG - Orange x1000")).toBe(
			"[SG] Orange x1000"
		);
		expect(sessionServer(names, gone, "FR | MvM x100")).toBe("[FR] MvM x100");
		expect(sessionServer(names, gone, "Test Server (staff)")).toBe(
			"Test Server (staff)"
		);
	});
});
