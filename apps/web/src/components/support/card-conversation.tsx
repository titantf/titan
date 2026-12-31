"use client";

// The conversation of a record on its card in a staff list (#2002): what was
// sent, the replies, and buttons to reply or close it in place. Its own page
// shows the same with StaffConversation.
import type { TicketThread } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";

import { Fold } from "@/components/core/fold";
import { QueryError } from "@/components/site/query-state";
import {
	CloseTicketButton,
	ticketPath,
} from "@/components/support/close-ticket";
import { answersSeen } from "@/components/support/format";
import { TicketThreadView } from "@/components/support/ticket-thread";
import { api } from "@/lib/api-client";

/* The editor is large: only for a reply. */
const TicketReplyBox = dynamic(
	() =>
		import("@/components/support/ticket-reply-box").then(
			(m) => m.TicketReplyBox
		),
	{ loading: () => <Skeleton className="h-48 rounded-lg" /> }
);

const threadKey = (number: number) => ["support", "thread", number] as const;

export function CardConversation({
	label,
	name,
	number,
	onChanged,
}: {
	/** What the number is of: "Report". */
	label: string;
	/** The same inside a sentence: "report". */
	name: string;
	number: number;
	/** After a reply or a close: reload the list. */
	onChanged: () => void;
}) {
	const client = useQueryClient();
	const [replying, setReplying] = useState(false);
	const thread = useQuery({
		queryFn: () => api.get<TicketThread>(ticketPath("staff", number)),
		queryKey: threadKey(number),
	});
	const reload = () => {
		client.invalidateQueries({ queryKey: threadKey(number) });
	};
	const changed = () => {
		setReplying(false);
		reload();
		onChanged();
	};
	if (thread.isLoadingError) {
		return (
			<QueryError
				error={thread.error}
				onRetry={() => thread.refetch()}
				title="Couldn't load the conversation"
			/>
		);
	}
	if (!thread.data) {
		return <Skeleton className="h-48 rounded-xl" />;
	}
	const { status } = thread.data.ticket;
	const seen = answersSeen(thread.data);
	return (
		<div className="grid min-w-0 gap-3">
			<Fold>
				<TicketThreadView name={label} staff thread={thread.data} />
			</Fold>
			{replying ? (
				<TicketReplyBox
					mode="staff"
					name={name}
					number={number}
					onChanged={changed}
					onNewAnswer={reload}
					seen={seen}
					status={status}
				/>
			) : (
				<div className="flex flex-wrap gap-2">
					<Button
						className="max-sm:h-11 max-sm:flex-1"
						onClick={() => setReplying(true)}
						variant="secondary"
					>
						Reply
					</Button>
					{status === 0 ? null : (
						<CloseTicketButton
							className="max-sm:h-11 max-sm:flex-1"
							mode="staff"
							name={name}
							number={number}
							onClosed={changed}
							onNewAnswer={reload}
							seen={seen}
							variant="outline"
						/>
					)}
				</div>
			)}
		</div>
	);
}
