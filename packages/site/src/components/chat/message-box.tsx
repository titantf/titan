"use client";

import { CHAT_MENTION_MAX } from "@hype/contracts/chat-limits";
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
import { ArrowUpIcon, SmileIcon } from "lucide-react";
import {
	type FormEvent,
	type KeyboardEvent,
	type ReactNode,
	useRef,
} from "react";
import { useMentionPicker } from "@/components/core/mention-picker/use-mention-picker";
import type { MentionCandidate } from "@/components/core/mention-picker/use-mention-search";
import { useMe } from "@/hooks/use-me";
import { isSubmitEnter } from "@/lib/keys";

import {
	draftKey,
	EMPTY_DRAFT,
	forgetLine,
	type PickedPlayer,
	returnDraft,
	sendLine,
	useChatDraft,
} from "./chat-drafts";
import { EmotePicker, emoteAsText } from "./emote-picker";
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

/** The picked players whose names are still in the message (SteamID64s). */
const pickedIn = (message: string, players: readonly PickedPlayer[]) =>
	[
		...new Set(
			players.filter((p) => message.includes(p.text)).map((p) => p.steamId)
		),
	].slice(-CHAT_MENTION_MAX);

/**
 * The message box of Chat and of private messages, like X's: a round button
 * for emotes and emoji on the left, one pill that grows to five lines, and a round send
 * button inside its right end that shows once there is text. Enter sends,
 * Shift+Enter breaks the line.
 *
 * What is typed stays with its chat (chat-drafts.ts): the box can be mounted
 * anew for another chat and back.
 *
 * `onType` hears every edit (the typing signal), `status` renders above the
 * pill (who is typing, live or not). `mentions={false}`: no @ list, where a
 * name means nobody in particular.
 */
export function MessageBox({
	busy,
	chat,
	countFrom,
	disabled = false,
	label = "Message",
	maxLength,
	mentions = true,
	onSend,
	onType,
	placeholder = "Message",
	size = "default",
	status,
}: {
	/** A message is on its way. */
	busy: boolean;
	/** The chat it writes to: each keeps its own unsent text. */
	chat: string;
	/** From this many characters on the box counts them. */
	countFrom?: number;
	disabled?: boolean;
	label?: string;
	maxLength: number;
	mentions?: boolean;
	/**
	 * Sends the text with the players picked in it (SteamID64s), under the key
	 * of this attempt. When it fails the text comes back to the box; the sender
	 * says what went wrong.
	 */
	onSend: (
		text: string,
		mentions: string[],
		idempotencyKey: string
	) => Promise<unknown>;
	onType?: (text: string) => void;
	placeholder?: string;
	size?: BubbleSize;
	status?: ReactNode;
}) {
	const key = draftKey(useMe().data?.user.id, chat);
	const [{ players, text: draft }, setDraft] = useChatDraft(key);
	const textarea = useRef<HTMLTextAreaElement>(null);
	const s = SIZE[size];

	const edit = (text: string, picks = players) => {
		// While a message is on its way its key stays: it can still come back.
		if (!(text || busy)) {
			forgetLine(key);
		}
		setDraft({ players: picks, text });
		onType?.(text);
	};

	const submit = (event?: FormEvent) => {
		event?.preventDefault();
		const message = draft.trim();
		if (!message || busy) {
			return;
		}
		const picks = pickedIn(message, players);
		setDraft(EMPTY_DRAFT);
		// Also when the player is in another chat by then.
		sendLine(key, { mentions: picks, text: message }, (idempotencyKey) =>
			onSend(message, picks, idempotencyKey)
		).catch(() => returnDraft(key, { players, text: message }));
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
		edit(next.text, [...players, { steamId: player.steamId, text }]);
		const el = textarea.current;
		requestAnimationFrame(() => {
			el?.focus();
			el?.setSelectionRange(next.caret, next.caret);
		});
	};

	const picker = useMentionPicker({ onPick: pickMention, prefer: "above" });

	const findMention = () => {
		const el = textarea.current;
		if (!(el && mentions) || el.selectionStart !== el.selectionEnd) {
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
		const text = `${draft.slice(0, start)}${token}${draft.slice(end)}`;
		// The box takes no more: half an emoji or emote is worse than none.
		if (text.length > maxLength) {
			return;
		}
		edit(text);
		requestAnimationFrame(() => {
			el?.focus();
			el?.setSelectionRange(start + token.length, start + token.length);
		});
	};

	const showSend = draft.trim() !== "" || busy;

	return (
		<div>
			{status}
			{countFrom !== undefined && draft.length >= countFrom ? (
				<p
					className="px-8 text-right text-muted-foreground text-xs tabular-nums"
					role="status"
				>
					{draft.length} of {maxLength} characters
				</p>
			) : null}
			<form className={cn("flex items-end", s.form)} onSubmit={submit}>
				<EmotePicker
					align="start"
					onPick={(emote) => insertEmote(emoteAsText(emote))}
					trigger={
						<Button
							aria-label="Emotes and emoji"
							className={cn(
								"rounded-full bg-tint hover:bg-tint-strong",
								s.emote
							)}
							size="icon-sm"
							type="button"
							variant="ghost"
						/>
					}
				>
					<SmileIcon />
				</EmotePicker>
				<div className="flex min-w-0 flex-1 items-end rounded-[22px] bg-input transition-shadow focus-within:ring-2 focus-within:ring-ring">
					<PlainTextarea
						aria-label={label}
						className={cn(
							"field-sizing-content min-w-0 flex-1 resize-none bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
							s.field
						)}
						data-chat-input
						disabled={disabled}
						maxLength={maxLength}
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
						placeholder={placeholder}
						ref={textarea}
						rows={1}
						value={draft}
					/>
					{showSend ? (
						<Button
							aria-label="Send message"
							busy={busy}
							className={cn(
								"m-1 shrink-0 rounded-full bg-brand text-brand-foreground hover:bg-brand/85",
								s.send
							)}
							disabled={disabled}
							size="icon"
							type="submit"
						>
							{busy ? <Spinner /> : <ArrowUpIcon />}
						</Button>
					) : null}
				</div>
			</form>
			{picker.list}
		</div>
	);
}
