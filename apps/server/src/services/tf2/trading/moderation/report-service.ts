// Reports on posts and comments, and the moderators' queue of them. A report
// is about someone else's content the reporter can see; one per reporter and
// target.

import type {
	Report,
	ReportInput,
	ReportQuery,
	ReportTargetKind,
} from "@hype/contracts/tf2-trading/moderation";
import { MAX_REPORT_DETAILS } from "@hype/contracts/tf2-trading/moderation";
import type { PostKind } from "@hype/contracts/tf2-trading/posts";
import type { Tf2PostDoc, Tf2ReportDoc } from "@hype/db";
import { Tf2TradeReportModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import type { PageResult } from "@hype/db/lib/pagination";
import { pageResult, parsePage } from "@hype/db/lib/pagination";
import type { TradingActor } from "../access";
import { assertNotOwnContent } from "../access";
import { loadComment } from "../comments/comment-service";
import { assertPlainText, POST_NAMES, Tf2TradingError } from "../errors";
import { assertMaxLength } from "../limits";
import { asFilter, loadVisiblePost } from "../posts/post-store";

export function presentReport(report: Tf2ReportDoc): Report {
	return {
		createdAt: report.createdAt.toISOString(),
		details: report.details,
		id: report._id.toString(),
		postId: report.postId.toString(),
		reason: report.reason,
		reporterId: report.reporterId.toString(),
		state: report.state,
		targetId: report.targetId.toString(),
		targetKind: report.targetKind,
	};
}

interface Target {
	id: Tf2ReportDoc["targetId"];
	kind: ReportTargetKind;
	/** What the target is called in messages ("listing", "comment"). */
	name: string;
	postId: Tf2ReportDoc["postId"];
}

async function fileReport(
	target: Target,
	reporter: TradingActor,
	input: ReportInput
): Promise<Report> {
	assertMaxLength(input.details ?? "", MAX_REPORT_DETAILS, "details");
	assertPlainText(input.details ?? "", "details");
	try {
		const report = await Tf2TradeReportModel.create({
			details: input.details ?? "",
			postId: target.postId,
			reason: input.reason,
			reporterId: reporter.userId,
			targetId: target.id,
			targetKind: target.kind,
		});
		return presentReport(report.toObject<Tf2ReportDoc>());
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			// biome-ignore lint/style/useErrorCause: `cause` is passed in the options argument
			throw new Tf2TradingError(
				409,
				"ALREADY_REPORTED",
				`You already reported this ${target.name}`,
				{ cause: error }
			);
		}
		throw error;
	}
}

/** Files a report on a post the reporter can see; one report per user and post. */
export async function reportPost(
	kind: PostKind,
	id: string,
	reporter: TradingActor,
	input: ReportInput
): Promise<Report> {
	const post = await loadVisiblePost<Tf2PostDoc>(kind, id, reporter);
	const name = POST_NAMES[kind].toLowerCase();
	assertNotOwnContent(post.ownerId, reporter, name); // SECURITY PASS: no self-reports
	return fileReport(
		{ id: post._id, kind, name, postId: post._id },
		reporter,
		input
	);
}

/** Files a report on a comment the reporter can see. */
export async function reportComment(
	id: string,
	reporter: TradingActor,
	input: ReportInput
): Promise<Report> {
	const { comment } = await loadComment(id, reporter);
	assertNotOwnContent(comment.authorId, reporter, "comment"); // SECURITY PASS: no self-reports
	return fileReport(
		{
			id: comment._id,
			kind: "comment",
			name: "comment",
			postId: comment.postId,
		},
		reporter,
		input
	);
}

/** The moderation queue, newest first; open reports unless the query says otherwise. */
export async function listReports(
	query: ReportQuery
): Promise<PageResult<Report>> {
	const window = parsePage(query);
	const filter = asFilter<Tf2ReportDoc>({
		state: query.state ?? "open",
		...(query.targetKind ? { targetKind: query.targetKind } : {}),
	});
	const [reports, total] = await Promise.all([
		Tf2TradeReportModel.find(filter)
			.sort("-createdAt -_id")
			.skip(window.skip)
			.limit(window.limit)
			.lean<Tf2ReportDoc[]>(),
		Tf2TradeReportModel.countDocuments(filter),
	]);
	return pageResult(reports.map(presentReport), total, window);
}
