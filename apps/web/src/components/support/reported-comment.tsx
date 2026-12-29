"use client";

import { COMMENT_REPORT_TYPES } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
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
	onChanged,
	refType,
	staleKey,
	status,
}: {
	number: number;
	/** Reloads what the page itself does not, such as a card in a list. */
	onChanged?: () => void;
	refType: string | undefined;
	/** Client data on the same page that shows the old state after a change. */
	staleKey?: readonly string[];
	status: number;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const restore = useSubmit(
		() => api.post(`/api/support/admin/tickets/${number}/report/restore`),
		{
			onSuccess: () => {
				onChanged?.();
				if (staleKey) {
					queryClient.invalidateQueries({ queryKey: staleKey });
				}
				router.refresh();
			},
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
				busy={restore.isPending}
				onClick={() => restore.mutate(undefined)}
				size="sm"
				variant="outline"
			>
				{status === 0 ? "Show it again" : "Close and show it again"}
			</Button>
		</section>
	);
}
