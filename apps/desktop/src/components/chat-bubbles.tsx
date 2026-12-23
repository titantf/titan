import type {
	ChatAuthor,
	ChatMention,
	ChatMessage,
	ChatPresence,
} from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { cn } from "cn";
import { Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import type { BubblePosition, MessageGroup } from "../lib/chat";
import {
	bubblePosition,
	messageParts,
	originText,
	presenceText,
} from "../lib/chat";
import type { FailedMessage } from "../lib/chat-store";
import { chatMenuItems } from "../lib/element-menus";
import { copyText } from "../lib/menu-target";
import { formatDateTime, relativeTime, useTimeZone } from "../lib/time";
import {
	AuthorAvatar,
	AuthorName,
	openProfile,
	RoleBadge,
} from "./chat-author";
import { useContextMenu } from "./context-menu";
import { LevelChip } from "./level-chip";

// The thread's pieces, shaped like the website's chat
// (apps/web/src/components/chat/message-bubbles.tsx): others' bubbles on
// --tint-strong, the player's own on --brand, the relative time of the last
// message under each group (the full date on hover), staff delete on hover.

/**
 * A relative time, refreshed every 30 s; on hover the full date in the
 * player's zone, with the zone (#960).
 */
export function RelativeTime({ date, zone }: { date: string; zone: string }) {
	const [label, setLabel] = useState(() => relativeTime(date));
	useEffect(() => {
		const update = () => setLabel(relativeTime(date));
		update();
		const timer = setInterval(update, 30_000);
		return () => clearInterval(timer);
	}, [date]);
	return (
		<time
			className="text-muted-foreground text-xs"
			dateTime={date}
			title={formatDateTime(date, zone)}
		>
			{label}
		</time>
	);
}

/**
 * Rounded 20 px; inside a group the corners on the avatar's side (left for
 * others, right for the player) tighten where bubbles meet.
 */
const CORNERS: Record<"own" | "other", Record<BubblePosition, string>> = {
	other: {
		first: "rounded-bl-md",
		last: "rounded-tl-md",
		middle: "rounded-l-md",
		single: "",
	},
	own: {
		first: "rounded-br-md",
		last: "rounded-tr-md",
		middle: "rounded-r-md",
		single: "",
	},
};

function MessageText({
	emotes,
	mentions,
	own,
	text,
}: {
	emotes: Record<string, string>;
	mentions?: ChatMention[];
	own: boolean;
	text: string;
}) {
	return messageParts(text, emotes, mentions).map((part, i) => {
		if ("emote" in part) {
			return (
				// biome-ignore lint/performance/noImgElement: a Vite app, no next/image; emotes from titan media only (lib/images.ts)
				<img
					alt={part.text}
					className="mx-px inline-block size-5 align-text-bottom"
					height={20}
					// biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
					key={i}
					referrerPolicy="no-referrer"
					src={part.emote}
					title={part.text}
					width={20}
				/>
			);
		}
		if ("steamId" in part) {
			// A mentioned player (titantf/titan#1568), as the website's pill.
			return (
				<button
					className={cn(
						"rounded-sm px-1 text-left font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
						own
							? "bg-brand-foreground/15 hover:bg-brand-foreground/25"
							: "bg-brand/15 text-brand-text hover:bg-brand/25"
					)}
					// biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
					key={i}
					onClick={() => openProfile(part.steamId)}
					title={`${part.text.slice(1)}'s profile`}
					type="button"
				>
					{part.text}
				</button>
			);
		}
		// biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
		return <span key={i}>{part.text}</span>;
	});
}

function NameRow({
	author,
	first,
	showServer,
}: {
	author: ChatAuthor;
	first: ChatMessage;
	showServer: boolean;
}) {
	const origin = originText(first, showServer);
	return (
		<div className="mb-0.5 flex flex-wrap items-center gap-1.5 px-1 text-xs">
			<AuthorName author={author} className="font-semibold" />
			<LevelChip level={author.level} />
			<RoleBadge badge={author.badge} />
			{origin ? (
				<span className="rounded-full bg-tint px-2 py-0.5 text-muted-foreground">
					{origin}
				</span>
			) : null}
		</div>
	);
}

/**
 * One author's run of messages as the website's bubbles: the player's own on
 * the right in the brand fill, others on the left in a quiet fill with their
 * avatar beside the last bubble and their name, level and role above the
 * first. The time of the last message sits under the group. Staff see a
 * delete button beside each bubble on hover. Right-click a bubble for Copy
 * text, View profile (others) and Delete (staff).
 */
export function MessageBubbles({
	canModerate,
	emotes,
	group,
	onDelete,
	showServer,
}: {
	canModerate: boolean;
	emotes: Record<string, string>;
	group: MessageGroup;
	onDelete: (id: string) => void;
	showServer: boolean;
}) {
	const { author, items, own } = group;
	const menuFor = useContextMenu();
	const zone = useTimeZone();
	const [first] = items;
	const last = items.at(-1);
	if (!(first && last)) {
		return null;
	}
	return (
		<li className={cn("flex flex-col", own ? "items-end" : "items-start")}>
			<div className="flex w-full items-end gap-2">
				{own ? null : (
					// Decorative (the name opens the profile too): out of the Tab
					// order and the log's spoken text, a click still opens it.
					<button
						aria-hidden="true"
						className="shrink-0 rounded-full"
						onClick={() => openProfile(author.steamId)}
						tabIndex={-1}
						type="button"
					>
						<AuthorAvatar author={author} />
					</button>
				)}
				<div
					className={cn(
						"flex min-w-0 max-w-[75%] flex-col gap-0.5",
						own ? "ml-auto items-end" : "items-start"
					)}
				>
					{own || group.sameAuthorAbove ? null : (
						<NameRow author={author} first={first} showServer={showServer} />
					)}
					{items.map((item, i) => (
						<div
							className={cn(
								"group/msg flex max-w-full items-center gap-1",
								own && "flex-row-reverse"
							)}
							key={item.id}
						>
							{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: a right-click shortcut only; each row also has a key path (Ctrl+C on selected text, the delete button, the author's name) */}
							<p
								className={cn(
									"selectable min-w-0 whitespace-pre-wrap break-words rounded-[20px] px-3.5 py-2 text-[15px] leading-snug",
									CORNERS[own ? "own" : "other"][
										bubblePosition(i, items.length)
									],
									own ? "bg-brand text-brand-foreground" : "bg-tint-strong"
								)}
								onContextMenu={menuFor(
									() =>
										chatMenuItems({
											copyText: () => copyText(item.message, "Message copied"),
											delete: canModerate ? () => onDelete(item.id) : undefined,
											viewProfile: own
												? undefined
												: () => openProfile(author.steamId),
										}),
									own ? "Your message" : author.name
								)}
								title={formatDateTime(item.createdAt, zone)}
							>
								<span className="sr-only">{own ? "You" : author.name}: </span>
								<MessageText
									emotes={emotes}
									mentions={item.mentions}
									own={own}
									text={item.message}
								/>
							</p>
							{canModerate ? (
								<Button
									aria-label="Delete message"
									className="shrink-0 rounded-full text-muted-foreground opacity-0 focus-visible:opacity-100 group-hover/msg:opacity-100"
									onClick={() => onDelete(item.id)}
									size="icon-xs"
									variant="ghost"
								>
									<Trash2Icon />
								</Button>
							) : null}
						</div>
					))}
				</div>
			</div>
			<span aria-hidden="true" className={cn("mt-1 px-1", own ? "" : "pl-10")}>
				<RelativeTime date={last.createdAt} zone={zone} />
			</span>
		</li>
	);
}

export function FailedBubble({
	failed,
	onRetry,
	retrying,
}: {
	failed: FailedMessage;
	onRetry: () => void;
	retrying: boolean;
}) {
	return (
		<li className="flex flex-col items-end gap-1">
			<p
				className="selectable min-w-0 max-w-[75%] whitespace-pre-wrap break-words rounded-[20px] bg-brand px-3.5 py-2 text-[15px] text-brand-foreground leading-snug opacity-50"
				title="Not sent"
			>
				<span className="sr-only">You (not sent): </span>
				{failed.message}
			</p>
			{retrying ? (
				<p className="px-1 text-muted-foreground text-xs" role="status">
					Sending…
				</p>
			) : (
				<p className="flex items-center gap-1 px-1 text-xs">
					<span aria-hidden="true" className="text-destructive/80">
						Not sent.
					</span>
					<button
						aria-label="Not sent. Retry"
						className="rounded-sm px-0.5 font-semibold text-destructive underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						onClick={onRetry}
						type="button"
					>
						Retry
					</button>
				</p>
			)}
		</li>
	);
}

/** "Name joined Server." or "5 players joined Server.", as on the website. */
export function PresenceLine({ item }: { item: ChatPresence }) {
	const { author, count } = item;
	return (
		<li className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center text-muted-foreground text-xs">
			{count ? (
				<span>{count} players</span>
			) : (
				<>
					<span aria-hidden="true">
						<AuthorAvatar author={author} className="size-4" />
					</span>
					<button
						className="rounded-sm font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						onClick={() => openProfile(author.steamId)}
						type="button"
					>
						{author.name}
					</button>
				</>
			)}
			<span className="min-w-0 [overflow-wrap:anywhere]">
				{presenceText(item)}.
			</span>
		</li>
	);
}

/** Where the unread messages start: a thin centred label, no rule. */
export function NewMessagesMarker() {
	return (
		<li className="mx-auto w-fit rounded-full bg-brand/15 px-3 py-0.5 font-semibold text-brand-text text-xs">
			New messages
		</li>
	);
}
