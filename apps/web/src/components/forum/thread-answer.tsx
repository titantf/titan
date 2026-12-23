"use client";

import { cn } from "@hype/ui/lib/utils";
import { CircleCheckIcon } from "lucide-react";
import Link from "next/link";
import { RelativeTime } from "@/components/site/relative-time";
import {
	ReportedNotice,
	useReportedFold,
} from "@/components/support/reported-fold";
import { TAP_AREA } from "@/lib/tap-area";
import { AuthorChip } from "./author-chip";
import { ForumMarkdown } from "./forum-markdown";
import { replyHref } from "./reply-href";
import type { CommentItem } from "./types";

/** The reply marked as the answer, under the first post (#1238). */
export function ThreadAnswer({
	answer,
	threadId,
}: {
	answer: CommentItem;
	threadId: string;
}) {
	const fold = useReportedFold(answer.fold);
	return (
		<section
			aria-labelledby="answer-title"
			className="space-y-2 rounded-2xl bg-success/10 p-4"
		>
			<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
				<h2
					className="inline-flex items-center gap-1.5 font-bold text-success"
					id="answer-title"
				>
					<CircleCheckIcon aria-hidden className="size-4" />
					Answer
				</h2>
				<AuthorChip author={answer.author} />
				<RelativeTime
					className="text-muted-foreground text-xs"
					date={answer.createdAt}
					withTitle
				/>
				<Link
					className={cn(
						"ml-auto text-muted-foreground text-sm hover:text-foreground hover:underline",
						TAP_AREA
					)}
					href={replyHref(threadId, answer.id)}
				>
					Go to reply
				</Link>
			</div>
			{fold.folded && fold.reason ? (
				<ReportedNotice onShow={fold.show} reason={fold.reason} />
			) : (
				<ForumMarkdown className="text-[15px]" html={answer.html} />
			)}
		</section>
	);
}
