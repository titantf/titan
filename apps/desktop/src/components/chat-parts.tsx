import type {
	ChatAuthor,
	ChatMessage,
	ChatViewers,
} from "@hype/contracts/chat";
import { membersLabel, unnamedLabel } from "@hype/contracts/chat-view";
import {
	draftKey,
	EMPTY_DRAFT,
	useChatDraft,
} from "@hype/site/components/chat/chat-drafts";
import {
	EmotePicker,
	emoteAsText,
} from "@hype/site/components/chat/emote-picker";
import { PlayerLink } from "@hype/site/components/social/profile-hover";
import { Button } from "@hype/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
	ArrowUpIcon,
	GlobeIcon,
	LoaderCircleIcon,
	SmileIcon,
	UsersIcon,
} from "lucide-react";
import type { KeyboardEvent } from "react";
import { useRef, useState } from "react";

import { CHAT_MAX, uuidV4 } from "../lib/chat";
import { sendChat } from "../lib/chat-send";
import type { FailedMessage } from "../lib/chat-store";
import { formatNumber } from "../lib/format";
import { useAccount } from "../lib/queries";
import { AuthorAvatar } from "./chat-author";

// The header's player list and the composer, shaped like the website's chat
// (channel-header-actions, composer).

function MemberRow({ member }: { member: ChatAuthor }) {
	return (
		<li>
			<PlayerLink
				className="flex items-center gap-2.5 rounded-lg px-1 py-1 outline-none hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
				steamId={member.steamId}
			>
				<span aria-hidden="true">
					<AuthorAvatar author={member} className="size-6" />
				</span>
				<span className="min-w-0 truncate font-medium text-sm">
					{member.name}
				</span>
			</PlayerLink>
		</li>
	);
}

/** Who has the server's chat open on the website, apart from the players. */
function ViewerList({ viewers }: { viewers: ChatViewers }) {
	const unnamed = unnamedLabel(viewers);
	return (
		<section aria-label="On the web" className="mt-2">
			<p className="flex items-center gap-1.5 px-1 font-semibold text-muted-foreground text-xs">
				<GlobeIcon aria-hidden="true" className="size-3.5" />
				On the web
			</p>
			{/* Room at the top: the first person's hat stands above the row. */}
			<ul className="space-y-0.5 pt-2">
				{viewers.people.map((person) => (
					<MemberRow key={person.steamId} member={person} />
				))}
			</ul>
			{unnamed ? (
				<p className="px-1 py-1 text-muted-foreground text-sm">{unnamed}</p>
			) : null}
		</section>
	);
}

/**
 * The header's online count, then how many more read the chat on the website;
 * opens the list of who is in the channel.
 */
export function ChannelPlayersButton({
	players,
	viewers,
}: {
	players: ChatAuthor[];
	/** None in Global, and from an older API. */
	viewers?: ChatViewers;
}) {
	const watching = viewers?.count ?? 0;
	return (
		<Popover>
			<PopoverTrigger
				render={
					<Button
						aria-label={membersLabel(players.length, watching)}
						className="h-9 gap-1.5 rounded-full px-3 text-foreground tabular-nums"
						variant="ghost"
					/>
				}
			>
				<UsersIcon aria-hidden="true" />
				{formatNumber(players.length)}
				{watching > 0 ? (
					<span className="flex items-center gap-1.5 text-muted-foreground">
						<GlobeIcon aria-hidden="true" />
						{formatNumber(watching)}
					</span>
				) : null}
			</PopoverTrigger>
			<PopoverContent align="end" className="w-72 rounded-xl p-3">
				<p className="font-bold text-sm">In this channel</p>
				{/* Room at the top: the first player's hat stands above the row. */}
				<div className="-mx-1 -mt-2 max-h-72 overflow-y-auto pt-2">
					{players.length === 0 ? (
						<p className="px-1 text-muted-foreground text-sm">
							Nobody is playing here right now.
						</p>
					) : (
						<ul className="space-y-0.5">
							{players.map((player) => (
								<MemberRow key={player.steamId} member={player} />
							))}
						</ul>
					)}
					{watching > 0 && viewers ? <ViewerList viewers={viewers} /> : null}
				</div>
			</PopoverContent>
		</Popover>
	);
}

/**
 * The message box, as on the website's page composer: the round emote
 * button, then a round field on --input with the round brand send button
 * inside once there is text. Enter sends, Shift+Enter makes a new line, an
 * IME composition is never sent. A line that fails leaves the box and stays
 * in the thread, faded, with Retry.
 */
export function Composer({
	channel,
	onFailed,
	onSent,
}: {
	channel: string;
	/** After the line was kept as failed (chat-send.ts). */
	onFailed: (failed: FailedMessage) => void;
	onSent: (sent: { emotes: Record<string, string>; item: ChatMessage }) => void;
}) {
	// Kept while the player looks at another channel.
	const [{ text }, setDraft] = useChatDraft(
		draftKey(useAccount().data?.user.id, `channel:${channel}`)
	);
	const setText = (next: string) => setDraft({ ...EMPTY_DRAFT, text: next });
	const box = useRef<HTMLTextAreaElement>(null);
	// One key per message, kept while retrying it: a resend after a lost
	// answer is not posted twice.
	const key = useRef(uuidV4());
	const [sending, setSending] = useState(false);
	const client = useQueryClient();
	const trimmed = text.trim();
	const tooLong = text.length > CHAT_MAX;
	const submit = () => {
		if (!trimmed || tooLong || sending) {
			return;
		}
		const message = { key: key.current, message: trimmed };
		// Sent or not, the line leaves the box: a failed one stays in the
		// thread (faded, with Retry and its own key).
		key.current = uuidV4();
		setText("");
		box.current?.focus();
		setSending(true);
		// Not a per-call mutation callback: those are dropped when the player
		// switches channel mid-send, and a failed line must still be kept.
		sendChat(channel, message, client)
			.then(onSent, () => onFailed(message))
			.finally(() => setSending(false));
	};
	const insertEmote = (token: string) => {
		const el = box.current;
		const start = el?.selectionStart ?? text.length;
		const end = el?.selectionEnd ?? text.length;
		setText(`${text.slice(0, start)}${token}${text.slice(end)}`);
		key.current = uuidV4();
		requestAnimationFrame(() => {
			el?.focus();
			el?.setSelectionRange(start + token.length, start + token.length);
		});
	};
	const showSend = trimmed !== "" || sending;
	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (
			event.key === "Enter" &&
			!event.shiftKey &&
			!event.nativeEvent.isComposing
		) {
			event.preventDefault();
			submit();
		}
	};
	return (
		<form
			className="flex shrink-0 items-end gap-2 px-4 pt-2 pb-4"
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<EmotePicker
				onPick={(emote) => insertEmote(emoteAsText(emote))}
				trigger={
					<Button
						aria-label="Emotes and emoji"
						className="size-10 rounded-full bg-tint hover:bg-tint-strong"
						size="icon-sm"
						type="button"
						variant="ghost"
					/>
				}
			>
				<SmileIcon />
			</EmotePicker>
			<div className="flex min-w-0 flex-1 items-end rounded-[22px] bg-input transition-shadow focus-within:ring-2 focus-within:ring-ring">
				<textarea
					aria-invalid={tooLong || undefined}
					aria-label="Message"
					className="field-sizing-content max-h-[8.5rem] min-h-10 min-w-0 flex-1 resize-none bg-transparent px-4 py-2 text-[15px] leading-6 outline-none placeholder:text-muted-foreground"
					onChange={(event) => {
						setText(event.target.value);
						key.current = uuidV4();
					}}
					onKeyDown={onKeyDown}
					placeholder="Message"
					ref={box}
					rows={1}
					value={text}
				/>
				{text.length > CHAT_MAX - 100 ? (
					<span
						aria-live="polite"
						className={cn(
							"shrink-0 self-center text-[11px] tabular-nums",
							tooLong ? "text-destructive" : "text-muted-foreground"
						)}
					>
						{text.length}/{CHAT_MAX}
					</span>
				) : null}
				{showSend ? (
					<Button
						aria-label="Send message"
						className="m-1 size-8 shrink-0 rounded-full bg-brand text-brand-foreground hover:bg-brand/85"
						disabled={!trimmed || tooLong}
						size="icon"
						type="submit"
					>
						{sending ? (
							<LoaderCircleIcon aria-hidden="true" className="animate-spin" />
						) : (
							<ArrowUpIcon aria-hidden="true" />
						)}
					</Button>
				) : null}
			</div>
		</form>
	);
}
