/** Markdown tables of a crawl, for the progress note and the final report. */
import { isFailure } from "./classify";
import type { ApiResult, PageResult } from "./crawl";
import type { Evidence } from "./evidence";
import { GATED_PAGES } from "./pages";

const cell = (value: unknown) =>
	value === null || value === undefined || value === ""
		? "-"
		: String(value).replaceAll("|", "\\|");

const row = (values: unknown[]) => `| ${values.map(cell).join(" | ")} |`;

/** `rid=<x-request-id> code=<error code>` of a failing answer. */
export const evidenceCell = (evidence: Evidence | undefined) =>
	evidence
		? [
				evidence.requestId ? `rid=${evidence.requestId}` : "",
				evidence.errorCode ? `code=${evidence.errorCode}` : "",
			]
				.filter(Boolean)
				.join(" ")
		: "";

export function verdictOf(flags: string[], notTested?: string): string {
	if (notTested) {
		return "NOT TESTED";
	}
	return isFailure(flags) ? "FAIL" : "ok";
}

export function pagesTable(results: PageResult[]): string {
	return [
		row([
			"route",
			"verdict",
			"status",
			"ttfb ms",
			"main api",
			"api status",
			"api ms",
			"flags",
			"evidence",
		]),
		row(["---", "---", "---", "---", "---", "---", "---", "---", "---"]),
		...results.map((result) =>
			row([
				result.route,
				verdictOf([...result.flags, ...result.apiFlags], result.notTested),
				result.status,
				result.ttfbMs,
				result.mainApi,
				result.apiStatus,
				result.apiMs,
				[...result.flags, ...result.apiFlags.map((flag) => `api:${flag}`)]
					.concat(result.notTested ? [result.notTested] : [])
					.join(" "),
				[
					evidenceCell(result.evidence),
					result.api ? `api ${evidenceCell(result.api)}` : "",
				]
					.filter((part) => part.trim())
					.join("; "),
			])
		),
	].join("\n");
}

export function apiTable(results: ApiResult[]): string {
	return [
		row(["api route", "verdict", "status", "ms", "flags", "evidence"]),
		row(["---", "---", "---", "---", "---", "---"]),
		...results.map((result) =>
			row([
				result.path,
				verdictOf(result.flags, result.notTested),
				result.status,
				result.p50,
				[...result.flags, result.notTested ?? ""].join(" ").trim(),
				evidenceCell(result.evidence),
			])
		),
	].join("\n");
}

export interface PerfRow {
	p50: number;
	p95: number;
	statuses: number[];
	url: string;
}

/** Slowest first by p95. */
export function perfTable(rows: PerfRow[]): string {
	const sorted = [...rows].sort((a, b) => b.p95 - a.p95);
	return [
		row(["api call", "p50 ms", "p95 ms", "tries", "statuses"]),
		row(["---", "---", "---", "---", "---"]),
		...sorted.map((entry) =>
			row([
				entry.url,
				entry.p50,
				entry.p95,
				entry.statuses.length,
				[...new Set(entry.statuses)].join(","),
			])
		),
	].join("\n");
}

export function counts(verdicts: string[]): string {
	const tally = new Map<string, number>();
	for (const verdict of verdicts) {
		tally.set(verdict, (tally.get(verdict) ?? 0) + 1);
	}
	return [...tally].map(([verdict, count]) => `${verdict} ${count}`).join(", ");
}

/** Param kinds no value was found for, and why. */
export function missingTable(missing: Map<string, string>): string {
	if (missing.size === 0) {
		return "Every dynamic param had a value.";
	}
	return [
		"Params without a value (not tested):",
		"",
		row(["kind", "why"]),
		row(["---", "---"]),
		...[...missing]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([kind, why]) => row([kind, why])),
	].join("\n");
}

const BY_DESIGN_404 = new Set(["query-404", "staff-404"]);

/** Pages whose 404 is by design, with the line that answers it (pages.ts GATED_PAGES). */
export function gatedTable(results: PageResult[]): string {
	const gated = results.filter((result) =>
		result.flags.some((flag) => BY_DESIGN_404.has(flag))
	);
	if (gated.length === 0) {
		return "No page answered a 404 by design.";
	}
	return [
		"404 by design (apps/web/src/app/, the line that answers it):",
		"",
		row(["route", "gate", "line"]),
		row(["---", "---", "---"]),
		...gated.map((result) =>
			row([
				result.route,
				GATED_PAGES[result.route]?.kind,
				GATED_PAGES[result.route]?.line,
			])
		),
	].join("\n");
}

/** 404 and switched-off pages that something on the site links to. */
export function linkedTable(results: PageResult[]): string {
	const linked = results.filter((result) => result.linkedFrom?.length);
	if (linked.length === 0) {
		return "No crawled page or sitemap entry links to a 404 or switched-off page.";
	}
	return [
		"Dead ends with live links:",
		"",
		row(["page", "flags", "linked from"]),
		row(["---", "---", "---"]),
		...linked.map((result) =>
			row([
				result.url,
				result.flags.join(" "),
				(result.linkedFrom ?? []).slice(0, 8).join(", "),
			])
		),
	].join("\n");
}
