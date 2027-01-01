"use client";

// The messages of one conversation (#249), oldest at the top. The scroller
// is a reversed column around one normal block: the browser itself starts it
// at the newest message, keeps it there when one arrives, and leaves the
// place alone when older ones load above. Only the viewer's own new message
// goes to the newest one from further up (use-list-scroll.ts). In a chat of
// several players (#1964) every message has a `sender`, and a run of theirs has
// their name and picture.
import type { ChatMention } from "@hype/contracts/chat";
import { Bubble, BubbleContent } from "@hype/ui/components/bubble";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { JumpToLatest } from "@/components/chat/jump-to-latest";
import { MessageText } from "@/components/chat/message-text";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerPicture } from "@/components/player/player-picture";
import { type OwnMenuRow, useOwnMenu } from "@/components/site/own-menu";
import { AuthorAvatar } from "@/components/social/author";
import { AuthorLevel } from "@/components/social/author-level";
import { PlayerLink } from "@/components/social/profile-hover";
import { RoleMarks } from "@/components/social/role-mark";
import { TimeAgo } from "@/components/social/time-ago";
import type { AuthorSummary } from "@/components/social/types";

import { endsRun, type RunMessage } from "./message-runs";
import { useListScroll } from "./use-list-scroll";

export interface ListMessage extends RunMessage {
	id: string;
	mentions?: ChatMention[];
	/** Taken down for everyone: a line stays that says so. */
	removed?: boolean;
	sender?: AuthorSummary | null;
	text: string;
}

const GONE = "Deleted player";

/** What a conversation adds to its messages. */
interface Slots<Message> {
	/** The buttons beside a message; not on a removed one. */
	actions?: (message: Message) => ReactNode;
	/** The same, as rows of the app's own right-click menu. */
	menu?: (message: Message) => OwnMenuRow[];
	/** Beside the time under the viewer's own messages. */
	ticks?: (message: Message) => ReactNode;
}

function SenderName({ sender }: { sender: AuthorSummary | null }) {
	return (
		<div className="mb-0.5 flex min-w-0 items-center gap-1.5 px-1 text-xs">
			{sender ? (
				<>
					<PlayerLink
						className="min-w-0 truncate font-semibold"
						steamId={sender.steamId}
					>
						<PlayerName
							flair={sender.flair}
							nameColor={sender.nameColor}
							steamId={sender.steamId}
							tags={sender.tags}
						>
							{sender.name}
						</PlayerName>
					</PlayerLink>
					<RoleMarks player={sender} />
					<AuthorLevel author={sender} show />
				</>
			) : (
				<span className="font-semibold text-muted-foreground">{GONE}</span>
			)}
		</div>
	);
}

/**
 * Beside the last bubble of a run, in the room the row leaves for it.
 * Decorative: the name above the run is the link.
 */
const PICTURE = "mr-1 -ml-10 size-8 shrink-0 self-end";

function SenderPicture({ sender }: { sender: AuthorSummary | null }) {
	return sender ? (
		<PlayerLink
			aria-hidden="true"
			className={PICTURE}
			steamId={sender.steamId}
			tabIndex={-1}
		>
			<AuthorAvatar author={sender} />
		</PlayerLink>
	) : (
		<span aria-hidden="true" className={PICTURE}>
			<PlayerPicture player={{ flair: null, name: GONE }} />
		</span>
	);
}

/** The words of a message, or the line that says it is gone. */
function MessageBody({
	emotes,
	from,
	message: { mentions, mine, removed, text },
}: {
	emotes: Record<string, string>;
	/** Read out before the message. */
	from: string;
	message: ListMessage;
}) {
	const speaker = (
		<span className="sr-only">{mine ? "You: " : `${from}: `}</span>
	);
	if (removed) {
		return (
			<p className="px-1 py-2 text-muted-foreground text-sm italic">
				{speaker}
				Message removed
			</p>
		);
	}
	return (
		<Bubble align={mine ? "end" : "start"} variant={mine ? "tinted" : "muted"}>
			<BubbleContent className="whitespace-pre-wrap text-[15px]">
				{speaker}
				<MessageText emotes={emotes} mentions={mentions} text={text} />
			</BubbleContent>
		</Bubble>
	);
}

/** Under the last message of a run: its time, and the ticks. */
function RunFoot({
	at,
	mine,
	ticks,
}: Pick<ListMessage, "at" | "mine"> & { ticks: ReactNode }) {
	return (
		<div
			className={cn(
				"mt-1 flex items-center gap-1 px-1 text-muted-foreground text-xs",
				mine ? "self-end" : "self-start"
			)}
		>
			<TimeAgo date={at} />
			{ticks}
		</div>
	);
}

/** The app's own right-click menu of a message; none on a removed one. */
function useMessageMenu<Message extends ListMessage>(
	message: Message,
	title: string,
	menu: Slots<Message>["menu"]
) {
	const ownMenu = useOwnMenu();
	return message.removed
		? undefined
		: ownMenu?.(() => menu?.(message) ?? [], title);
}

function MessageRow<Message extends ListMessage>({
	actions,
	emotes,
	first,
	last,
	menu,
	message,
	name,
	ticks,
}: Slots<Message> & {
	emotes: Record<string, string>;
	first: boolean;
	last: boolean;
	message: Message;
	name: string;
}) {
	const { at, mine, removed, sender } = message;
	/** Undefined in a conversation with one player, who is in the header. */
	const other = mine ? undefined : sender;
	const several = other !== undefined;
	const from = several ? (other?.name ?? GONE) : name;
	const onContextMenu = useMessageMenu(
		message,
		mine ? "Your message" : from,
		menu
	);
	return (
		// The app's right-click menu only repeats what the buttons of the row do.
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: see above
		<li
			className={cn(
				"flex flex-col",
				last ? "pb-3" : "pb-1",
				several && "pl-10"
			)}
			onContextMenu={onContextMenu}
		>
			{first && several ? <SenderName sender={other} /> : null}
			<div className={cn("flex items-center gap-1", mine && "justify-end")}>
				{last && several ? <SenderPicture sender={other} /> : null}
				{mine && !removed ? actions?.(message) : null}
				<MessageBody emotes={emotes} from={from} message={message} />
				{mine || removed ? null : actions?.(message)}
			</div>
			{last ? (
				<RunFoot
					at={at}
					mine={mine}
					ticks={mine && !removed ? ticks?.(message) : null}
				/>
			) : null}
		</li>
	);
}

const never = () => false;

export function MessageList<Message extends ListMessage>({
	actions,
	emotes,
	isRead = never,
	label,
	menu,
	messages,
	name,
	older,
	ticks,
}: Slots<Message> & {
	/** Emote name to image, for all of `messages`. */
	emotes: Record<string, string>;
	/** The two ticks of a message; the last one with them shows its time. */
	isRead?: (message: Message) => boolean;
	/** The accessible name: whose messages these are. */
	label: string;
	/** Newest first, as the server sends them. */
	messages: readonly Message[];
	/** The other player, where messages have no `sender`. */
	name: string;
	/** The control above the oldest loaded message. */
	older?: ReactNode;
}) {
	const shown = messages.toReversed();
	const view = useListScroll(messages);
	return (
		<div className="relative flex min-h-0 flex-1 flex-col">
			<section
				aria-label={label}
				className="relative flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain px-4 md:px-6"
				onScroll={view.onScroll}
				ref={view.scroller}
				// Keyboards scroll it with the arrow keys, also without a button in it.
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region
				tabIndex={0}
			>
				<div className="pt-3">
					{older}
					<div aria-live="polite" aria-relevant="additions" role="log">
						<ul>
							{shown.map((message, i) => {
								const before = shown[i - 1];
								return (
									<MessageRow
										actions={actions}
										emotes={emotes}
										first={!before || endsRun(before, message, isRead)}
										key={message.id}
										last={endsRun(message, shown[i + 1], isRead)}
										menu={menu}
										message={message}
										name={name}
										ticks={ticks}
									/>
								);
							})}
						</ul>
					</div>
				</div>
			</section>
			{view.showJump ? (
				<JumpToLatest count={view.count} onClick={view.toNewest} />
			) : null}
		</div>
	);
}
