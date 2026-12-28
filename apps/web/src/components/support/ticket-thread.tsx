import {
	TICKET_SOURCE_LABELS,
	type TicketThread,
	ticketCategoryLabel,
} from "@hype/contracts/support";
import { Card, CardContent } from "@hype/ui/components/card";
import type { ReactNode } from "react";
import { ViewerDate } from "@/components/core/viewer-date";
import { PostBody } from "@/components/social/photo-stack/post-body";
import { ClosedNote } from "./closed-note";
import { PersonChip } from "./person-chip";
import { TicketStatusBadge } from "./status-badge";
import { TicketFiles } from "./ticket-files";

/** Ticket header + original message + replies (date ASC). Server component. */
export function TicketThreadView({
	facts = true,
	name = "Ticket",
	staff = false,
	thread,
}: {
	/** Off where the page has its own card with these facts. */
	facts?: boolean;
	/** What the number is of, on pages that are not about tickets. */
	name?: string;
	/** Read by staff, not by the player who sent it. */
	staff?: boolean;
	thread: TicketThread;
}) {
	const { ticket, replies } = thread;
	return (
		<div className="space-y-4">
			{facts ? (
				<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
					<span>
						{name}{" "}
						<span className="text-foreground tabular-nums">
							#{ticket.number}
						</span>
					</span>
					<span>{ticketCategoryLabel(ticket.category)}</span>
					<span>Source: {TICKET_SOURCE_LABELS[ticket.source]}</span>
					<span>
						Created <ViewerDate at={ticket.createdAt} format="time" />
					</span>
					<TicketStatusBadge
						label={ticket.statusLabel}
						status={ticket.status}
					/>
				</div>
			) : null}
			{ticket.status === 0 ? <ClosedNote staff={staff} /> : null}
			<Message
				author={ticket.owner}
				createdAt={ticket.createdAt}
				html={ticket.html}
				staff={false}
			>
				<TicketFiles files={ticket.attachments} />
			</Message>
			{replies.length > 0 ? (
				<div className="space-y-3">
					<h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
						Replies ({replies.length})
					</h2>
					{replies.map((r) => (
						<Message
							author={r.author}
							createdAt={r.createdAt}
							html={r.html}
							key={r.id}
							staff={r.staff}
						/>
					))}
				</div>
			) : null}
		</div>
	);
}

function Message({
	author,
	children,
	createdAt,
	html,
	staff,
}: {
	author: TicketThread["ticket"]["owner"];
	/** Below the text (the ticket's files). */
	children?: ReactNode;
	createdAt: string;
	html: string;
	staff: boolean;
}) {
	return (
		<Card className={staff ? "border-foreground/20" : undefined} size="sm">
			<CardContent className="space-y-3">
				<div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
					<PersonChip person={author} staff={staff} />
					<ViewerDate
						at={createdAt}
						className="shrink-0 text-muted-foreground text-xs"
						format="time"
					/>
				</div>
				<PostBody html={html} />
				{children}
			</CardContent>
		</Card>
	);
}
