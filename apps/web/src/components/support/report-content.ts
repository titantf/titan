import type { ContentReportType } from "@hype/contracts/support";

/** Server limit for `reason` (POST /api/support/reports). */
export const REPORT_REASON_MAX = 2000;

/** What a report calls the reported thing ("Report this post"). */
export const REPORT_LABEL: Record<ContentReportType, string> = {
	comment: "comment",
	contract: "job",
	profile_comment: "comment",
	forum_comment: "comment",
	forum_thread: "thread",
	post: "post",
	trade_post: "trade post",
};
