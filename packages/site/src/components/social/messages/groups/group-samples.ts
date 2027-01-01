// Layout-only samples for the loading screens of guild and group chats; they
// are measured by Skullet and never shown.
import { SAMPLE_FOLLOWS } from "@/components/social/social-samples";

import { SAMPLE_MESSAGES } from "../message-samples";
import type { ChatCard, ChatMessageView, ChatRowView } from "./group-queries";

export const SAMPLE_CHAT: ChatCard = {
	guild: null,
	id: "sample",
	kind: "group",
	memberCount: 8,
	muted: false,
	name: "Payload night crew",
	picture: null,
	ref: "guild",
};

export const SAMPLE_GROUP_MESSAGES: ChatMessageView[] = SAMPLE_MESSAGES.map(
	({ at, id, mine, seq, text }, i) => ({
		at,
		canRemove: false,
		id,
		mine,
		removed: false,
		sender: SAMPLE_FOLLOWS[i % SAMPLE_FOLLOWS.length]?.player ?? null,
		seq,
		text,
	})
);

/** The list's rows while it loads. */
export const SAMPLE_CHAT_ROWS: ChatRowView[] = SAMPLE_GROUP_MESSAGES.slice(
	0,
	2
).map((last) => ({ ...SAMPLE_CHAT, id: last.id, last, unread: 0 }));
