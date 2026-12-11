// Audit evlog NDJSON wide events for context coverage and PII that survived
// redaction. Read-only; prints a JSON report.
//
//   bun scripts/log-audit.ts [--fail] <events.jsonl> [...more.jsonl]
//   bun run check:logs <events.jsonl>          (same as --fail)
//
// `bun run test:e2e` feeds it the production API's stdout automatically and
// fails the run when a finding is reported. Reports:
//   - fields present per event (coverage of route/client/user/economy/…)
//   - mutating requests (POST/PUT/PATCH/DELETE) with no context beyond the
//     generic request fields
//   - PII / secret patterns that survived redaction (IPv6, raw emails,
//     `?key=` / `token=` query secrets, gs_ server tokens, cookies, bearer
//     tokens) and oversized request ids
// With `--fail`, exits 1 when any PII sample or oversized request id is found.
import { readFileSync } from "node:fs";

/** Fields every event has; an event with only these carries no context. */
export const GENERIC_FIELDS = new Set([
	"client",
	"clientRequestId",
	"duration",
	"durationMs",
	"environment",
	"error",
	"idempotency",
	"level",
	"method",
	"path",
	"requestId",
	"requestLogs",
	"route",
	"service",
	"status",
	"timestamp",
	"user",
	"userId",
]);

export const PII_PATTERNS: [name: string, re: RegExp][] = [
	// Full or "::"-compressed IPv6 inside a JSON string (not a /48 prefix).
	[
		"ipv6",
		/"(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}"|"(?:[0-9a-f]{0,4}:){1,6}:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5}"/iu,
	],
	["raw-email", /"[\w.+-]{2,}@(?!\*\*\*)[\w-]+\.[a-z]{2,}"/iu],
	[
		"query-key",
		/[?&](?:key|token|access_token)=(?!\[REDACTED\])[^&"*\s]{6,}/iu,
	],
	["gs-token", /gs_[A-Za-z0-9_-]{20,}/u],
	["cookie", /hype\.session_token=|better-auth\.session/u],
	["bearer", /Bearer (?!\*\*\*)[A-Za-z0-9._~+/-]{12,}/u],
];

const ID_RE = /[0-9a-f]{24}/gu;
const NUMBER_RE = /\b\d{5,}\b/gu;

export interface LogAuditReport {
	bareMutations: Record<string, number>;
	events: number;
	fieldCoverage: Record<string, number>;
	levels: Record<string, number>;
	longRequestIds: number;
	piiSamples: Record<string, string[]>;
}

const bump = (m: Map<string, number>, k: string) =>
	m.set(k, (m.get(k) ?? 0) + 1);

const sorted = (m: Map<string, number>) =>
	Object.fromEntries([...m].sort((a, b) => b[1] - a[1]));

/** Audit NDJSON text (non-JSON lines are skipped). */
export function auditLines(lines: Iterable<string>): LogAuditReport {
	let events = 0;
	let longRequestIds = 0;
	const fields = new Map<string, number>();
	const bare = new Map<string, number>();
	const levels = new Map<string, number>();
	const pii = new Map<string, string[]>();
	for (const line of lines) {
		if (!line.startsWith("{")) {
			continue;
		}
		let e: Record<string, unknown>;
		try {
			e = JSON.parse(line);
		} catch {
			continue;
		}
		events += 1;
		bump(levels, String(e.level));
		for (const k of Object.keys(e)) {
			bump(fields, k);
		}
		if (typeof e.requestId === "string" && e.requestId.length > 64) {
			longRequestIds += 1;
		}
		const method = String(e.method ?? "");
		if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
			const extra = Object.keys(e).filter((k) => !GENERIC_FIELDS.has(k));
			if (extra.length === 0) {
				const route =
					typeof e.route === "string"
						? e.route
						: String(e.path).replace(ID_RE, ":id").replace(NUMBER_RE, ":n");
				bump(bare, `${method} ${route}`);
			}
		}
		for (const [name, re] of PII_PATTERNS) {
			const m = line.match(re);
			if (m) {
				const list = pii.get(name) ?? [];
				if (list.length < 3) {
					list.push(m[0].slice(0, 80));
				}
				pii.set(name, list);
			}
		}
	}
	return {
		bareMutations: sorted(bare),
		events,
		fieldCoverage: sorted(fields),
		levels: sorted(levels),
		longRequestIds,
		piiSamples: Object.fromEntries(pii),
	};
}

/** Findings that fail `--fail` (PII or oversized ids). */
export const auditFailures = (report: LogAuditReport): string[] => [
	...Object.keys(report.piiSamples).map((name) => `pii:${name}`),
	...(report.longRequestIds > 0 ? ["long-request-ids"] : []),
];

if (import.meta.main) {
	const args = process.argv.slice(2);
	const fail = args.includes("--fail");
	const files = args.filter((a) => a !== "--fail");
	if (files.length === 0) {
		console.error("usage: bun scripts/log-audit.ts [--fail] <events.jsonl>...");
		process.exit(2);
	}
	const report = auditLines(
		files.flatMap((f) => readFileSync(f, "utf8").split("\n"))
	);
	console.log(JSON.stringify(report, null, 2));
	const failures = auditFailures(report);
	if (fail && failures.length > 0) {
		console.error(`✗ log audit: ${failures.join(", ")}`);
		process.exit(1);
	}
	if (fail && report.events === 0) {
		console.error("✗ log audit: no wide events in the input");
		process.exit(1);
	}
}
