// The shared shapes of the check command (scripts/ci/check.ts): profiles,
// steps and step results, and the repo root every module resolves from.
import { join } from "node:path";
import type { TestCase } from "./junit";

export const ROOT = join(import.meta.dir, "..", "..");

export const PROFILES = ["server", "light", "full"] as const;
export type Profile = (typeof PROFILES)[number];

export interface Step {
	/** Argv, without a shell. `bun` is replaced by the running Bun binary. */
	cmd?: string[];
	cwd?: string;
	/** Step-only variables (these do override, like the old job's `env:`). */
	env?: Record<string, string>;
	/** In-process check, for what the old workflow did with grep. */
	fn?: (env: Record<string, string | undefined>) => string[];
	/** A `bun test` step: the run appends a JUnit reporter to `cmd`. */
	junit?: boolean;
	name: string;
	/** The smallest profile that runs the step. */
	tier: Profile;
	title: string;
}

/** `warn`: the step failed only on quarantined tests (the run stays green). */
export type StepStatus = "fail" | "pass" | "skipped" | "warn";
export interface StepResult {
	exitCode: number | null;
	ms: number;
	name: string;
	/** Quarantined failures, shown in the summary. */
	quarantined?: TestCase[];
	status: StepStatus;
}
