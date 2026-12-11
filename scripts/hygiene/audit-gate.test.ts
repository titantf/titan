// Dependency audit gate (scripts/supply/audit-gate.ts, CI job "Dependency
// audit"): allowlist entries carry an owner and an expiry and fail once
// expired; trade-bot runtime moderates are reported.
// supply-trade-bot-deprecated-runtime-deps.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JSONC } from "bun";
import type { Advisory } from "../supply/audit-gate";
import {
	evaluate,
	parseAllowlist,
	parseAudit,
	productionClosure,
} from "../supply/audit-gate";

const ROOT = join(import.meta.dir, "..", "..");
const TODAY = new Date("2026-10-25T12:00:00Z");

describe("allowlist format", () => {
	test("owner, expiry and reason are required", () => {
		const { entries, errors } = parseAllowlist(
			[
				"# comment",
				"",
				"GHSA-aaaa-bbbb-cccc  owner=trade-bot  expires=2027-01-31  # ok",
				"GHSA-dddd-eeee-ffff  # no owner, no expiry",
				"GHSA-gggg-hhhh-jjjj  owner=web expires=2027-01-31",
				"GHSA-kkkk-mmmm-nnnn  owner=web expires=31.01.2027  # bad date",
				"NOT-AN-ID  owner=web expires=2027-01-31  # x",
			].join("\n"),
			TODAY
		);
		expect(entries.map((e) => e.id)).toEqual([
			"GHSA-aaaa-bbbb-cccc",
			"GHSA-dddd-eeee-ffff",
			"GHSA-gggg-hhhh-jjjj",
			"GHSA-kkkk-mmmm-nnnn",
		]);
		expect(entries[0]).toMatchObject({
			owner: "trade-bot",
			expires: "2027-01-31",
			reason: "ok",
		});
		expect(errors.join("\n")).toContain("GHSA-dddd-eeee-ffff has no owner=");
		expect(errors.join("\n")).toContain(
			"GHSA-dddd-eeee-ffff needs expires=YYYY-MM-DD"
		);
		expect(errors.join("\n")).toContain(
			'GHSA-gggg-hhhh-jjjj has no "# reason"'
		);
		expect(errors.join("\n")).toContain("GHSA-kkkk-mmmm-nnnn needs expires=");
		expect(errors.join("\n")).toContain('"NOT-AN-ID" is not a GHSA id');
	});

	test("an expired or far-future entry fails; the expiry day itself passes", () => {
		const check = (expires: string) =>
			parseAllowlist(
				`GHSA-aaaa-bbbb-cccc owner=x expires=${expires} # r`,
				TODAY
			).errors;
		expect(check("2026-10-25")).toEqual([]);
		expect(check("2026-10-24")[0]).toContain("expired on 2026-10-24");
		expect(check("2028-01-01")[0]).toContain("more than 366 days out");
	});

	test("the committed allowlist is valid and unexpired today", () => {
		const { entries, errors } = parseAllowlist(
			readFileSync(join(ROOT, ".github/audit-allowlist.txt"), "utf8"),
			new Date()
		);
		expect(errors).toEqual([]);
		expect(entries.length).toBeGreaterThan(0);
	});
});

describe("gate", () => {
	const advisory = (over: Partial<Advisory>): Advisory => ({
		id: "GHSA-aaaa-bbbb-cccc",
		package: "pkg",
		severity: "high",
		title: "t",
		vulnerableVersions: "<2.0.0",
		...over,
	});

	test("parses bun audit --json", () => {
		expect(
			parseAudit(
				JSON.stringify({
					request: [
						{
							url: "https://github.com/advisories/GHSA-p8p7-x288-28g6",
							severity: "moderate",
							title: "SSRF",
							vulnerable_versions: "<=2.88.2",
						},
					],
				})
			)
		).toEqual([
			{
				id: "GHSA-p8p7-x288-28g6",
				package: "request",
				severity: "moderate",
				title: "SSRF",
				vulnerableVersions: "<=2.88.2",
			},
		]);
	});

	test("unaccepted high/critical fails; accepted passes; stale entries are reported", () => {
		const allowlist = parseAllowlist(
			[
				"GHSA-aaaa-bbbb-cccc owner=x expires=2027-01-01 # r",
				"GHSA-zzzz-zzzz-zzzz owner=x expires=2027-01-01 # gone",
			].join("\n"),
			TODAY
		).entries;
		const result = evaluate({
			advisories: [
				advisory({}),
				advisory({ id: "GHSA-new0-new0-new0", severity: "critical" }),
			],
			allowlist,
			allowlistErrors: [],
			tradeBot: new Map(),
		});
		expect(result.failures).toHaveLength(1);
		expect(result.failures[0]).toContain("critical GHSA-new0-new0-new0");
		expect(result.stale[0]).toContain("GHSA-zzzz-zzzz-zzzz");
	});

	test("moderates warn only when the trade bot's closure has a vulnerable version", () => {
		const result = evaluate({
			advisories: [
				advisory({
					package: "request",
					severity: "moderate",
					vulnerableVersions: "<=2.88.2",
				}),
				advisory({
					id: "GHSA-x",
					package: "qs",
					severity: "moderate",
					vulnerableVersions: "<6.14.1",
				}),
				advisory({ id: "GHSA-y", package: "other", severity: "moderate" }),
			],
			allowlist: [],
			allowlistErrors: [],
			tradeBot: new Map([
				["request", new Set(["2.88.2"])],
				["qs", new Set(["6.15.0"])],
			]),
		});
		expect(result.failures).toEqual([]);
		expect(result.warnings).toHaveLength(1);
		expect(result.warnings[0]).toContain("request@2.88.2");
	});

	test("the trade bot's closure follows nested bun.lock entries", () => {
		const lock = JSONC.parse(readFileSync(join(ROOT, "bun.lock"), "utf8"));
		const closure = productionClosure(lock as never, "apps/trade-bot");
		expect(closure.get("steam-user")).toEqual(new Set(["5.3.0"]));
		expect(closure.get("@cypress/request")).toEqual(new Set(["4.0.1"]));
		expect(closure.has("request")).toBe(false);
		// The root overrides leave a single protobufjs 7 (steam-appticket 2.x)
		// and swap request for @cypress/request (resolved under its alias).
		const protobuf = [...(closure.get("protobufjs") ?? [])];
		expect(protobuf.length).toBeGreaterThan(0);
		expect(protobuf.every((v) => v.startsWith("7."))).toBe(true);
		expect(closure.get("steam-appticket")).toEqual(new Set(["2.0.1"]));
		// dev-only tooling is not part of the runtime closure.
		expect(closure.has("typescript")).toBe(false);
	});
});
