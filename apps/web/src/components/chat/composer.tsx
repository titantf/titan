"use client";

import type { PostMessageResponse } from "@hype/contracts/chat";
import { CHAT_MESSAGE_MAX } from "@hype/contracts/chat-limits";
import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MessageBox } from "@/components/chat/message-box";
import type { BubbleSize } from "@/components/chat/message-bubbles";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

interface Draft {
	/** The box keeps it, so a resend is still one message. */
	idempotencyKey: string;
	mentions: string[];
	message: string;
}

/** The message box of a chat channel. */
export function Composer({
	channelId,
	disabled,
	onSent,
	onType,
	status,
	size,
}: {
	channelId: string;
	disabled: boolean;
	onSent: (data: PostMessageResponse) => void;
	onType?: (text: string) => void;
	status?: ReactNode;
	size?: BubbleSize;
}) {
	const send = useMutation({
		mutationFn: ({ idempotencyKey, mentions, message }: Draft) =>
			api.post<PostMessageResponse>(
				"/api/chat/messages",
				{
					channel: channelId,
					message,
					...(mentions.length > 0 ? { mentions } : {}),
				},
				{ idempotencyKey }
			),
		onError: (error) => {
			// The box puts the text back.
			toast.error(
				error instanceof ApiError && error.code === "RATE_LIMITED"
					? "Slow down: you are sending messages too quickly."
					: error.message
			);
		},
		onSuccess: onSent,
	});
	return (
		<MessageBox
			busy={send.isPending}
			chat={`channel:${channelId}`}
			disabled={disabled}
			maxLength={CHAT_MESSAGE_MAX}
			onSend={(message, mentions, idempotencyKey) =>
				send.mutateAsync({ idempotencyKey, mentions, message })
			}
			onType={onType}
			size={size}
			status={status}
		/>
	);
}
