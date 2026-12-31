import type { TicketThread } from "@hype/contracts/support";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { answersSeen } from "@/components/support/format";
import { load } from "@/components/support/server-api";
import { TicketReplyBox } from "@/components/support/ticket-reply-box";
import { TicketThreadView } from "@/components/support/ticket-thread";

/**
 * The conversation of a record on its own staff page (#1629; an application,
 * a sponsorship, a map or Titanium request, a server order): what was sent, the replies and the reply box. `number` is null
 * when the conversation is gone. Server component.
 */
export async function StaffConversation({
	number,
	staleKey,
}: {
	number: number | null;
	/** Client data of the record that a reply or closing changes. */
	staleKey?: readonly string[];
}) {
	const thread =
		number === null
			? null
			: await load<TicketThread>(`/api/support/admin/tickets/${number}`);
	if (!thread?.ok) {
		return (
			<Panel>
				<PanelTitle hint="It is gone." title="Conversation" />
			</Panel>
		);
	}
	const { ticket } = thread.data;
	return (
		<>
			<TicketThreadView name="Conversation" staff thread={thread.data} />
			<TicketReplyBox
				mode="staff"
				name="conversation"
				number={ticket.number}
				seen={answersSeen(thread.data)}
				staleKey={staleKey}
				status={ticket.status}
			/>
		</>
	);
}
