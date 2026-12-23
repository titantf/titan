"use client";

import type { PostMessageResponse } from "@hype/contracts/chat";
import {
	CHAT_MENTION_MAX,
	CHAT_MESSAGE_MAX,
} from "@hype/contracts/chat-limits";
import {
	type MentionQuery,
	mentionName,
	replaceMentionQuery,
	settledMentionQuery,
} from "@hype/contracts/mentions";
import { Button } from "@hype/ui/components/button";
import { PlainTextarea } from "@hype/ui/components/plain-input";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { ArrowUpIcon } from "lucide-react";
import {
	type FormEvent,
	type KeyboardEvent,
	type ReactNode,
	useRef,
	useState,
} from "react";
import { useMentionPicker } from "@/components/core/mention-picker/use-mention-picker";
import type { MentionCandidate } from "@/components/core/mention-picker/use-mention-search";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { isSubmitEnter } from "@/lib/keys";
import { toast } from "@/lib/toast";

import { EmotePicker } from "./emote-picker";
import type { BubbleSize } from "./message-bubbles";

const SIZE = {
	compact: {
		emote: "size-9",
		field: "max-h-[7.25rem] min-h-9 px-3.5 py-2 text-sm leading-5",
		form: "gap-1.5 px-3 pt-1.5 pb-3",
		send: "size-7",
	},
	default: {
		emote: "size-10",
		field:
			// 16 px on phones: smaller text makes iOS zoom in on focus.
			"max-h-[8.5rem] min-h-10 px-4 py-2 text-base leading-6 md:text-[15px]",
		form: "gap-2 px-4 pt-2 pb-4",
		send: "size-8",
	},
} as const;

/** A player picked from the @ list, and what the box says for them. */
interface PickedPlayer {
	steamId: string;
	text: string;
}

/** The picked players whose names are still in the message (SteamID64s). */
const pickedIn = (message: string, players: readonly PickedPlayer[]) =>
	[
		...new Set(
			players.filter((p) => message.includes(p.text)).map((p) => p.steamId)
		),
	].slice(-CHAT_MENTION_MAX);

/**
 * The message box, like X's: a round emote button on the left, one pill
 * that grows to five lines, and a round send button inside its right end
 * that shows once there is text. Enter sends, Shift+Enter breaks the line.
 *
 * Plug points for the live chat (kept as props so it never collides with
 * this layout): `onType` hears every edit (the typing signal), `status`
 * renders above the pill (who is typing, live or not).
 */
export function Composer({
	channelId,
	disabled,
	onSent,
	onType,
	status,
	size = "default",
}: {
	channelId: string;
	disabled: boolean;
	onSent: (data: PostMessageResponse) => void;
	onType?: (text: string) => void;
	status?: ReactNode;
	size?: BubbleSize;
}) {
	const [draft, setDraft] = useState("");
	const textarea = useRef<HTMLTextAreaElement>(null);
	const attempt = useAttemptKey();
	const s = SIZE[size];

	// Everyone picked for this message: the server still decides who the names
	// mean, a pick only settles which of two players with one name it is.
	const chosen = useRef<PickedPlayer[]>([]);

	const send = useMutation({
		mutationFn: (message: string) => {
			const mentions = pickedIn(message, chosen.current);
			const body = {
				channel: channelId,
				message,
				...(mentions.length > 0 ? { mentions } : {}),
			};
			return api.post<PostMessageResponse>("/api/chat/messages", body, {
				idempotencyKey: attempt.keyFor(body),
			});
		},
		onError: (error, message) => {
			// Restoring the same text lets a resend reuse the attempt's key.
			setDraft((d) => d || message);
			toast.error(
				error instanceof ApiError && error.code === "RATE_LIMITED"
					? "Slow down: you are sending messages too quickly."
					: error.message
			);
		},
		onSuccess: (data) => {
			attempt.reset();
			chosen.current = [];
			onSent(data);
		},
	});

	const edit = (text: string) => {
		setDraft(text);
		onType?.(text);
	};

	const submit = (event?: FormEvent) => {
		event?.preventDefault();
		const message = draft.trim();
		if (!message || send.isPending) {
			return;
		}
		setDraft("");
		send.mutate(message);
		// The send button goes away with the text: keep focus in the box
		// instead of dropping it to <body> after a click on it.
		textarea.current?.focus();
	};

	// A phone keyboard building a word (#911): no search until it ends.
	const composing = useRef(false);
	// The mention just picked: its plain text must not open the list again.
	const picked = useRef<{ start: number; text: string } | null>(null);

	// Chat lines go to game servers as plain text (#770): a picked player is
	// their name, and who it is goes along with the message (titantf/titan#1568).
	const pickMention = (player: MentionCandidate, at: MentionQuery) => {
		const text = `@${mentionName(player.name) || player.username || ""}`;
		const next = replaceMentionQuery(draft, at, text);
		picked.current = { start: at.start, text };
		chosen.current.push({ steamId: player.steamId, text });
		edit(next.text);
		const el = textarea.current;
		requestAnimationFrame(() => {
			el?.focus();
			el?.setSelectionRange(next.caret, next.caret);
		});
	};

	const picker = useMentionPicker({ onPick: pickMention, prefer: "above" });

	const findMention = () => {
		const el = textarea.current;
		if (!el || el.selectionStart !== el.selectionEnd) {
			picker.show(null);
			return;
		}
		const at = settledMentionQuery(
			composing.current,
			el.value,
			el.selectionStart
		);
		const done = picked.current;
		if (
			at &&
			done?.start === at.start &&
			el.value.startsWith(done.text, at.start)
		) {
			picker.show(null);
			return;
		}
		picked.current = null;
		picker.show(
			at && {
				at,
				box: el,
				measure: () => el.getBoundingClientRect(),
			}
		);
	};

	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (picker.onKeyDown(event)) {
			return;
		}
		if (isSubmitEnter(event) && !event.shiftKey) {
			event.preventDefault();
			submit();
		}
	};

	const insertEmote = (token: string) => {
		const el = textarea.current;
		const start = el?.selectionStart ?? draft.length;
		const end = el?.selectionEnd ?? draft.length;
		edit(`${draft.slice(0, start)}${token}${draft.slice(end)}`);
		requestAnimationFrame(() => {
			el?.focus();
			el?.setSelectionRange(start + token.length, start + token.length);
		});
	};

	const showSend = draft.trim() !== "" || send.isPending;

	return (
		<div>
			{status}
			<form className={cn("flex items-end", s.form)} onSubmit={submit}>
				<EmotePicker
					align="start"
					className={cn("rounded-full bg-tint hover:bg-tint-strong", s.emote)}
					onPick={insertEmote}
				/>
				<div className="flex min-w-0 flex-1 items-end rounded-[22px] bg-input transition-shadow focus-within:ring-2 focus-within:ring-ring">
					<PlainTextarea
						aria-label="Message"
						className={cn(
							"field-sizing-content min-w-0 flex-1 resize-none bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
							s.field
						)}
						data-chat-input
						disabled={disabled}
						maxLength={CHAT_MESSAGE_MAX}
						{...picker.boxProps}
						onBlur={() => picker.show(null)}
						onChange={(e) => {
							edit(e.target.value);
							findMention();
						}}
						onCompositionEnd={() => {
							composing.current = false;
							findMention();
						}}
						onCompositionStart={() => {
							composing.current = true;
							picker.show(null);
						}}
						onKeyDown={onKeyDown}
						onSelect={findMention}
						placeholder="Message"
						ref={textarea}
						rows={1}
						value={draft}
					/>
					{showSend ? (
						<Button
							aria-label="Send message"
							className={cn(
								"m-1 shrink-0 rounded-full bg-brand text-brand-foreground hover:bg-brand/85",
								s.send
							)}
							disabled={disabled || send.isPending}
							size="icon"
							type="submit"
						>
							{send.isPending ? <Spinner /> : <ArrowUpIcon />}
						</Button>
					) : null}
				</div>
			</form>
			{picker.list}
		</div>
	);
}
