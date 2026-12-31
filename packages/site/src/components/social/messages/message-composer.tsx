"use client";

// The message box of a conversation, with one player or with several: the one
// Chat uses.
import { PRIVATE_MESSAGE_MAX } from "@hype/contracts/private-messages";
import type { ReactNode } from "react";

import { MessageBox } from "@/components/chat/message-box";

import type { SendInput } from "./message-queries";

/** The counter shows from here on. */
const NEAR_LIMIT = PRIVATE_MESSAGE_MAX - 100;

/** What the box needs of `useSendTo`. */
interface Send {
	isPending: boolean;
	mutateAsync: (message: SendInput) => Promise<unknown>;
}

export function MessageComposer({
	name,
	onType,
	send,
	status,
	to,
}: {
	/** Who reads it: the player, or the chat. */
	name: string;
	onType?: (text: string) => void;
	send: Send;
	/** Above the box: who is typing. */
	status?: ReactNode;
	/** The conversation: a SteamID64 or the id of a chat. */
	to: string;
}) {
	return (
		<MessageBox
			busy={send.isPending}
			chat={`message:${to}`}
			countFrom={NEAR_LIMIT}
			label={`Message to ${name}`}
			maxLength={PRIVATE_MESSAGE_MAX}
			onSend={(text, mentions, key) =>
				send.mutateAsync({ key, mentions, text })
			}
			onType={onType}
			placeholder="Write a message"
			status={status}
		/>
	);
}
