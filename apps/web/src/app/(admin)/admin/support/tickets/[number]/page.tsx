import type { TicketThread } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { answersSeen } from "@/components/support/format";
import { ReportReviewPanel } from "@/components/support/report-review";
import { ReportedCommentPanel } from "@/components/support/reported-comment";
import { load } from "@/components/support/server-api";
import { StaffDenied } from "@/components/support/staff-denied";
import { TicketGithubPanel } from "@/components/support/ticket-github";
import { TicketReplyBox } from "@/components/support/ticket-reply-box";
import { TicketThreadView } from "@/components/support/ticket-thread";
import { TopicStaffControls } from "@/components/support/topic-staff-controls";

export const metadata: Metadata = { title: "Ticket" };

/** The review panels for the ticket's kind, above its conversation. */
function TicketPanels({ thread }: { thread: TicketThread }) {
	const { ticket, topic } = thread;
	return (
		<>
			<ReportReviewPanel number={ticket.number} owner={ticket.owner.name} />
			<ReportedCommentPanel
				number={ticket.number}
				refType={ticket.ref?.type}
				status={ticket.status}
			/>
			{ticket.github ? (
				<TicketGithubPanel
					github={ticket.github}
					number={ticket.number}
					open={ticket.status !== 0}
				/>
			) : null}
			{topic?.current ? (
				<TopicStaffControls link topic={topic.current} />
			) : null}
		</>
	);
}

/** One ticket for staff; a record with its own section (#1629) opens there. */
export default async function AdminTicketPage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const n = Number.parseInt((await params).number, 10);
	if (!(n > 0)) {
		notFound();
	}
	const res = await load<TicketThread>(`/api/support/admin/tickets/${n}`);
	if (!res.ok && res.status === 404) {
		// Ban appeals were tickets before #1629: an old link opens the appeal.
		const appeal = await load<{ number: number }>(
			`/api/admin/ban-appeals/${n}`
		);
		if (appeal.ok) {
			redirect(`/admin/ban-appeals/${n}` as Route);
		}
		notFound();
	}
	if (res.ok && res.data.ticket.section) {
		redirect(res.data.ticket.section as Route);
	}
	return (
		<PageContainer>
			<Link
				className={buttonVariants({
					className: "mb-3 -ml-2",
					size: "sm",
					variant: "ghost",
				})}
				href="/admin/support/tickets"
			>
				<ArrowLeftIcon /> Support tickets
			</Link>
			{res.ok ? (
				<>
					<PageHeader title={res.data.ticket.subject} />
					<TicketPanels thread={res.data} />
					<TicketThreadView staff thread={res.data} />
					<div className="mt-6">
						<TicketReplyBox
							mode="staff"
							number={res.data.ticket.number}
							seen={answersSeen(res.data)}
							status={res.data.ticket.status}
						/>
					</div>
				</>
			) : (
				<StaffDenied status={res.status} />
			)}
		</PageContainer>
	);
}
