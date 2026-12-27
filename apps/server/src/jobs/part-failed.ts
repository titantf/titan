// "Part of this failed" (#2598): a job that goes on past an item it could not do
// returns how many in `failed`, and says in `Job.partFailed` what that means for
// players. Staff read it in their tickets channel, once a day per job at most
// (./alert.ts). The reasons are in the log, where each item failed.
import type { Job, JobContext } from "./types";

/** Alert kind; a success does not re-arm it, so it stays once a day. */
export const PART_FAILED_ALERT = "part-failed";

/** How many items the result of a run counts as failed. */
export function failedIn(result: unknown): number {
	const failed = (result as { failed?: unknown } | null | undefined)?.failed;
	return typeof failed === "number" && failed > 0 ? failed : 0;
}

/** Tell staff when a finished run could not do all of its work. */
export async function alertPartFailed(
	job: Pick<Job, "partFailed">,
	result: unknown,
	alert: JobContext["alert"]
): Promise<void> {
	const failed = failedIn(result);
	if (job.partFailed && failed > 0) {
		await alert(
			PART_FAILED_ALERT,
			`${job.partFailed} Failed in this run: ${failed}. The reason is in the site's log.`,
			{ failed }
		);
	}
}
