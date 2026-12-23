import {
	TICKET_SOURCE_LABELS,
	type TicketThread,
} from "@hype/contracts/support";
import { Card, CardContent } from "@hype/ui/components/card";
import { LockIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ViewerDate } from "@/components/core/viewer-date";
import { PostBody } from "@/components/social/photo-stack/post-body";
import { PersonChip } from "./person-chip";
import { TicketStatusBadge } from "./status-badge";
import { TicketFiles } from "./ticket-files";

/** Ticket header + original message + replies (date ASC). Server component. */
export function TicketThreadView({ thread }: { thread: TicketThread }) {
	const { ticket, replies } = thread;
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
				<span>
					Ticket{" "}
					<span className="font-mono text-foreground">#{ticket.number}</span>
				</span>
				<span>{ticket.category}</span>
				<span>Source: {TICKET_SOURCE_LABELS[ticket.source]}</span>
				<span>
					Created <ViewerDate at={ticket.createdAt} format="time" />
				</span>
				<TicketStatusBadge label={ticket.statusLabel} status={ticket.status} />
			</div>
			{ticket.status === 0 ? (
				<div className="flex items-start gap-2 rounded-lg bg-tint p-3 text-muted-foreground text-sm">
					<LockIcon className="mt-0.5 size-4 shrink-0" />
					<p>
						<strong className="text-foreground">This case is closed.</strong> If
						your issue has not been resolved, you can reopen it by adding a
						reply.
					</p>
				</div>
			) : null}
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
				<div className="flex items-start justify-between gap-3">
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
