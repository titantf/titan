import { hasRole } from "@hype/auth/role-rank";
import type { ReportDetail } from "@hype/contracts/admin-reports";
import type { TicketThread } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StaffPage } from "@/components/admin/kit/surface";
import { ReportDetailView } from "@/components/admin/reports/report-detail";
import { REPORTS_KEY } from "@/components/admin/reports/report-text";
import { requireAdminRole } from "@/components/admin/require-role";
import { answersSeen } from "@/components/support/format";
import { ReportReviewPanel } from "@/components/support/report-review";
import { ReportedCommentPanel } from "@/components/support/reported-comment";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";
import { TicketReplyBox } from "@/components/support/ticket-reply-box";
import { TicketThreadView } from "@/components/support/ticket-thread";

export const metadata: Metadata = { title: "Report" };

/**
 * The conversation with the reporter, in the order of the card in the list:
 * the report, "show it again" for a comment that is still up, review, reply.
 */
function Conversation({
	report,
	thread,
}: {
	report: ReportDetail;
	thread: TicketThread;
}) {
	const { ticket } = thread;
	return (
		<>
			<TicketThreadView facts={false} name="Report" staff thread={thread} />
			{report.content?.item?.state === "visible" ? (
				<ReportedCommentPanel
					number={ticket.number}
					refType={ticket.ref?.type}
					staleKey={REPORTS_KEY}
					status={ticket.status}
				/>
			) : null}
			<ReportReviewPanel number={ticket.number} owner={ticket.owner.name} />
			<TicketReplyBox
				mode="staff"
				name="report"
				number={ticket.number}
				seen={answersSeen(thread)}
				staleKey={REPORTS_KEY}
				status={ticket.status}
			/>
		</>
	);
}

/** One player or content report (mod+; delete: admin) and its conversation. */
export default async function ReportPage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const n = Number.parseInt((await params).number, 10);
	if (!(n > 0)) {
		notFound();
	}
	const me = await requireAdminRole("mod", `/admin/reports/${n}`);
	const [res, thread] = await Promise.all([
		load<ReportDetail>(`/api/support/admin/reports/${n}`),
		load<TicketThread>(`/api/support/admin/tickets/${n}`),
	]);
	if (!res.ok && res.status === 404) {
		notFound();
	}
	return (
		<StaffPage title={res.ok ? `#${n} ${res.data.subject}` : "Report"}>
			<Link
				className={buttonVariants({
					className: "-ml-2 w-fit",
					size: "sm",
					variant: "ghost",
				})}
				href="/admin/reports"
			>
				<ArrowLeftIcon /> Player reports
			</Link>
			{res.ok ? (
				<ReportDetailView
					canDelete={hasRole(me.user.role, "admin")}
					initial={res.data}
					seen={thread.ok ? answersSeen(thread.data) : undefined}
					viewerId={me.user.id}
				/>
			) : (
				<StaffDenied status={res.status} />
			)}
			{res.ok && thread.ok ? (
				<Conversation report={res.data} thread={thread.data} />
			) : null}
		</StaffPage>
	);
}
