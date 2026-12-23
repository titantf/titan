import type {
	BanAppealMessage,
	BanAppealThread,
} from "@hype/contracts/ban-appeal";
import { Badge } from "@hype/ui/components/badge";
import { Card, CardContent } from "@hype/ui/components/card";
import { PostBody } from "@/components/social/photo-stack/post-body";
import { TicketStatusBadge } from "@/components/support/status-badge";
import { BanAppealReply } from "./ban-appeal-reply";
import { ViewerDate } from "./viewer-date";

/**
 * The player's own ban appeal on the ban page (#1474): what they wrote, what
 * staff answered and the decision, with a reply box while it is open.
 */
export function BanAppealThreadView({
	thread,
	token,
}: {
	thread: BanAppealThread;
	/** Ban token of a refused sign-in; a locked session needs none. */
	token?: string;
}) {
	return (
		<section aria-labelledby="ban-appeal-title" className="space-y-4">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<h2 className="font-semibold text-lg" id="ban-appeal-title">
					Your appeal #{thread.number}
				</h2>
				<TicketStatusBadge label={thread.statusLabel} status={thread.status} />
			</div>
			<ol className="space-y-3">
				{thread.messages.map((message) => (
					<li key={message.id}>
						<Message message={message} />
					</li>
				))}
			</ol>
			{thread.canReply ? (
				<BanAppealReply number={thread.number} token={token} />
			) : null}
			<p className="text-muted-foreground text-xs">
				{thread.status === 0
					? "This appeal is closed and takes no more replies. You can still read it here."
					: "A staff vote decides every appeal. The staff member who banned you can't vote on it. The result is posted here and emailed to you."}
			</p>
		</section>
	);
}

function Message({ message }: { message: BanAppealMessage }) {
	return (
		<Card
			className={message.staff ? "border-foreground/20" : undefined}
			size="sm"
		>
			<CardContent className="space-y-3">
				<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
					<p className="flex min-w-0 items-center gap-2 font-medium text-sm">
						<span className="truncate">{message.author}</span>
						{message.staff ? <Badge variant="secondary">Staff</Badge> : null}
					</p>
					<ViewerDate
						at={message.createdAt}
						className="shrink-0 text-muted-foreground text-xs"
						format="time"
					/>
				</div>
				<PostBody html={message.html} />
			</CardContent>
		</Card>
	);
}
