"use client";

import { COMMENT_REPORT_TYPES } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { useRouter } from "next/navigation";

import { useSubmit } from "@/components/support/use-submit";
import { api } from "@/lib/api-client";

const isCommentReport = (type: string | undefined) =>
	(COMMENT_REPORT_TYPES as readonly string[]).includes(type ?? "");

/**
 * Staff side of a comment report (#201): the reporter no longer sees the
 * comment, and nobody does while several reports wait. "Show it again"
 * closes the report and lifts that for everyone.
 */
export function ReportedCommentPanel({
	number,
	refType,
	status,
}: {
	number: number;
	refType: string | undefined;
	status: number;
}) {
	const router = useRouter();
	const restore = useSubmit(
		() => api.post(`/api/support/admin/tickets/${number}/report/restore`),
		{
			onSuccess: () => router.refresh(),
			success: "Report closed. The comment shows again for everyone.",
		}
	);
	if (!isCommentReport(refType)) {
		return null;
	}
	return (
		<section
			aria-label="Reported comment"
			className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tint p-4"
		>
			<div className="min-w-0 space-y-1 text-sm">
				<h2 className="font-medium text-sm">Reported comment</h2>
				<p className="text-muted-foreground">
					Hidden for the reporter, and for everyone while several reports wait.
					If it breaks no rule, show it again.
				</p>
			</div>
			<Button
				disabled={restore.isPending}
				onClick={() => restore.mutate(undefined)}
				size="sm"
				variant="outline"
			>
				{status === 0 ? "Show it again" : "Close and show it again"}
			</Button>
		</section>
	);
}
