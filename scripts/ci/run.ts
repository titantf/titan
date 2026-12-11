// Running the selected steps in order, and the summary, exit code and commit
// status of a finished run.
import type { StatusState } from "./commit-status";
import type { TestCase } from "./junit";
import { QUARANTINE_FILE } from "./quarantine";
import type { Step, StepResult, StepStatus } from "./step";

/** What an executor reports: the exit code, plus a status for test steps. */
export type ExecResult =
	| number
	| { exitCode: number; quarantined?: TestCase[]; status?: StepStatus };
export type Executor = (step: Step) => Promise<ExecResult> | ExecResult;

/** Runs the steps in order; with `bail`, the rest are `skipped` after a failure. */
export async function runSteps(
	steps: Step[],
	exec: Executor,
	options: { bail: boolean; now?: () => number; log?: (line: string) => void }
): Promise<StepResult[]> {
	const now = options.now ?? (() => performance.now());
	const log = options.log ?? console.log;
	const results: StepResult[] = [];
	let stop = false;
	for (const [index, step] of steps.entries()) {
		if (stop) {
			results.push({
				exitCode: null,
				ms: 0,
				name: step.name,
				status: "skipped",
			});
			continue;
		}
		log(`\n==> [${index + 1}/${steps.length}] ${step.name}: ${step.title}`);
		const start = now();
		let outcome: Exclude<ExecResult, number>;
		try {
			const raw = await exec(step);
			outcome = typeof raw === "number" ? { exitCode: raw } : raw;
		} catch (error) {
			log(`${step.name}: ${(error as Error).message}`);
			outcome = { exitCode: 1 };
		}
		const ms = now() - start;
		const status: StepStatus =
			outcome.status ?? (outcome.exitCode === 0 ? "pass" : "fail");
		log(
			`<== ${step.name} ${status} in ${formatMs(ms)} (exit ${outcome.exitCode})`
		);
		results.push({
			exitCode: outcome.exitCode,
			ms,
			name: step.name,
			status,
			...(outcome.quarantined?.length
				? { quarantined: outcome.quarantined }
				: {}),
		});
		if (status === "fail" && options.bail) {
			stop = true;
		}
	}
	return results;
}

export function formatMs(ms: number): string {
	if (ms < 60_000) {
		return `${(ms / 1000).toFixed(1)}s`;
	}
	const minutes = Math.floor(ms / 60_000);
	const seconds = Math.round((ms % 60_000) / 1000);
	return `${minutes}m${String(seconds).padStart(2, "0")}s`;
}

export function exitCodeOf(results: StepResult[]): number {
	return results.some((r) => r.status === "fail") ? 1 : 0;
}

export function summary(results: StepResult[], profile: Profile): string {
	const width = Math.max(4, ...results.map((r) => r.name.length));
	const lines = [
		`\nSummary (profile ${profile})`,
		`${"step".padEnd(width)}  result   time      exit`,
	];
	for (const r of results) {
		lines.push(
			`${r.name.padEnd(width)}  ${r.status.padEnd(7)}  ${(r.status === "skipped" ? "-" : formatMs(r.ms)).padEnd(8)}  ${r.exitCode ?? "-"}`
		);
	}
	const quarantined = results.flatMap((r) =>
		(r.quarantined ?? []).map((c) => ({ step: r.name, test: c }))
	);
	if (quarantined.length > 0) {
		lines.push(
			`!!! ${quarantined.length} QUARANTINED TEST(S) FAILED (${QUARANTINE_FILE}; they do not fail the run, fix them before they expire):`,
			...quarantined.map(
				({ step, test }) => `!!!   ${step}: ${test.file} > ${test.fullName}`
			)
		);
	}
	const failed = results.filter((r) => r.status === "fail");
	const total = results.reduce((sum, r) => sum + r.ms, 0);
	lines.push(
		failed.length === 0
			? `all ${results.length} steps passed in ${formatMs(total)}`
			: `${failed.length} of ${results.length} steps failed: ${failed.map((r) => r.name).join(", ")}`
	);
	return lines.join("\n");
}

/** The commit status for a finished run. */
export function statusOf(results: StepResult[]): {
	description: string;
	state: StatusState;
} {
	const failed = results.filter((r) => r.status === "fail");
	const total = formatMs(results.reduce((sum, r) => sum + r.ms, 0));
	if (failed.length === 0) {
		const warned = results.filter((r) => r.status === "warn").length;
		return {
			description: `${results.length}/${results.length} steps passed in ${total}${warned ? ` (${warned} with quarantined failures)` : ""}`,
			state: "success",
		};
	}
	return {
		description: `failed: ${failed.map((r) => r.name).join(", ")}`,
		state: "failure",
	};
}
