"use client";

import type {
	ReportReview,
	ReportReviewResult,
} from "@hype/contracts/reward-tickets";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { ReasonDialog } from "@/components/core/reason-dialog";
import { useSubmit } from "@/components/support/use-submit";
import { api } from "@/lib/api-client";
import { countLabel, formatDate } from "@/lib/format";

const reviewKey = (n: number) => ["support", "report-review", n] as const;
const tickets = (n: number) => countLabel(n, "ticket");

/**
 * Staff review of a report ticket: "Approve report" credits the reporter
 * reward tickets once; "Reverse approval" takes them back.
 */
export function ReportReviewPanel({
	number,
	owner,
}: {
	number: number;
	owner: string;
}) {
	const queryClient = useQueryClient();
	const { data } = useQuery({
		queryFn: () =>
			api.get<ReportReview>(
				`/api/support/admin/tickets/${number}/report-review`
			),
		queryKey: reviewKey(number),
	});
	const update = (r: ReportReviewResult) => {
		queryClient.setQueryData(reviewKey(number), r);
	};
	const approve = useSubmit(
		() =>
			api.post<ReportReviewResult>(
				`/api/support/admin/tickets/${number}/report/approve`
			),
		{
			onSuccess: update,
			success: (r) =>
				r.tickets > 0
					? `Report approved. +${tickets(r.tickets)} to ${owner}.`
					: "Report approved.",
		}
	);
	const reverse = useSubmit(
		(reason: string) =>
			api.post<ReportReviewResult>(
				`/api/support/admin/tickets/${number}/report/reverse`,
				{ reason }
			),
		{
			onSuccess: update,
			success: (r) =>
				`Approval reversed. ${tickets(r.tickets)} taken back from ${owner}.`,
		}
	);
	if (!data?.eligible) {
		return null;
	}
	return (
		<section
			aria-label="Report review"
			className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tint p-4"
		>
			<div className="min-w-0 space-y-1 text-sm">
				<div className="flex flex-wrap items-center gap-2">
					<h2 className="font-medium text-sm">Report review</h2>
					{data.approved ? (
						<Badge variant="secondary">Approved, +{tickets(data.amount)}</Badge>
					) : null}
				</div>
				<p className="text-muted-foreground">
					{data.approved
						? `Approved on ${formatDate(data.approvedAt)}. ${owner} got ${tickets(data.amount)}.`
						: `Approving gives ${owner} +${tickets(data.perReport)}, once per report.`}
					{data.self ? " You cannot approve your own report." : ""}
				</p>
			</div>
			{data.approved ? (
				<ReasonDialog
					confirmLabel="Reverse approval"
					description={`Takes back the ${tickets(data.amount)} ${owner} got for this report (never below 0). Logged in the staff log.`}
					destructive
					onConfirm={(reason) => reverse.mutateAsync(reason)}
					title="Reverse this approval?"
					trigger={
						<Button
							busy={reverse.isPending}
							className="pointer-coarse:h-11 max-sm:h-11"
							size="sm"
							variant="outline"
						/>
					}
				>
					Reverse approval
				</ReasonDialog>
			) : (
				<Button
					busy={approve.isPending}
					className="pointer-coarse:h-11 max-sm:h-11"
					disabled={data.self}
					onClick={() => approve.mutate(undefined)}
					size="sm"
				>
					{approve.isPending
						? "Approving…"
						: `Approve report (+${tickets(data.perReport)})`}
				</Button>
			)}
		</section>
	);
}
