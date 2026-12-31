/**
 * The chat of a party (titantf/titan#2202) as it is drawn: messages of one
 * player together, and what happened in between. Pure (bun-tested).
 */
import type { ChatAuthor, ChatMessage } from "@hype/contracts/chat";
import type { PartyChatEvent, PartyChatLine } from "@hype/contracts/party-chat";

import {
	type Entry,
	type Group,
	groupEntries,
	messageEntry,
} from "@/components/chat/message-groups";

type Messages = Extract<Group, { kind: "msgs" }>;

/** What a player did in the party. */
export interface PartyHappening {
	author: ChatAuthor;
	id: string;
	kind: "happening";
	mine: boolean;
	text: string;
}
export type PartyChatRow = Messages | PartyHappening;

/** After the player's name, or after "You". */
export function happeningText({
	kind,
	mine,
	text,
}: {
	kind: PartyChatEvent;
	mine: boolean;
	text: string;
}): string {
	switch (kind) {
		case "join":
			return "joined";
		case "leave":
			return "left";
		case "lead":
			return mine ? "lead the party now" : "leads the party now";
		case "pick":
			return `picked ${text || "something else to play"}`;
		default:
			return mine ? "were removed" : "was removed";
	}
}

const messageOf = ({
	at,
	author,
	id,
	mine,
	text,
}: PartyChatLine): ChatMessage => ({
	author,
	channel: "party",
	createdAt: at,
	id,
	map: "",
	message: text,
	mine,
	serverName: "",
	web: false,
});

/** The lines from the oldest to the newest; something that happened splits them. */
export function chatRows(lines: readonly PartyChatLine[]): PartyChatRow[] {
	const rows: PartyChatRow[] = [];
	let run: Entry[] = [];
	const endRun = () => {
		for (const group of groupEntries(run)) {
			if (group.kind === "msgs") {
				rows.push(group);
			}
		}
		run = [];
	};
	for (const line of lines) {
		if (line.kind === "text") {
			run.push(messageEntry(messageOf(line)));
			continue;
		}
		endRun();
		rows.push({
			author: line.author,
			id: line.id,
			kind: "happening",
			mine: line.mine,
			text: happeningText({
				kind: line.kind,
				mine: line.mine,
				text: line.text,
			}),
		});
	}
	endRun();
	return rows;
}

/**
 * Whether there is nothing to mark read up to the `newest` line. One of the
 * player's own can stand below messages they have not seen: a pick, a new lead.
 */
export const isChatRead = (
	{ last, unread }: { last: string | null; unread: number },
	newest: Pick<PartyChatLine, "id" | "mine"> | undefined
): boolean => !newest || (unread === 0 && (newest.mine || newest.id === last));

/** The number on the Chat tab. */
export const unreadLabel = (unread: number): string =>
	unread > 9 ? "9+" : String(unread);
