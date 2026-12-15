"use client";

import type {
	ChatAuthor,
	ChatMessage,
	ChatPresence,
} from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { Trash2Icon } from "lucide-react";

import { RelativeTime } from "@/components/site/relative-time";
import { PlayerLink } from "@/components/social/profile-hover";
import { formatDateTime } from "@/lib/format";

import { AuthorAvatar, AuthorName, LevelPill, RoleBadge } from "./author";
import { EmoteText } from "./emote-text";
import {
	type BubblePosition,
	type BubbleSide,
	bubblePosition,
	originText,
} from "./message-groups";

/** The page's bubbles, or the mini chat's smaller ones. */
export type BubbleSize = "default" | "compact";

/**
 * Rounded 20 px; inside a group the corners on the avatar's side (left for
 * others, right for the viewer) tighten where bubbles meet.
 */
const CORNERS: Record<BubbleSide, Record<BubblePosition, string>> = {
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

const SIZE = {
	compact: {
		avatar: "sm",
		bubble: "px-3 py-1.5 text-sm",
		column: "max-w-[85%]",
		indent: "pl-8",
	},
	default: {
		avatar: "default",
		bubble: "px-3.5 py-2 text-[15px]",
		column: "max-w-[75%]",
		indent: "pl-10",
	},
} as const;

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
			<LevelPill author={author} />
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
 * One author's run of messages as X-style bubbles: the viewer's own on the
 * right in the accent, others on the left in a quiet fill with their avatar
 * beside the last bubble and their name, level and role above the first.
 * The time of the last message sits under the group.
 */
export function MessageGroup({
	author,
	side,
	msgs,
	showServer,
	canModerate,
	onDelete,
	emotes,
	size = "default",
}: {
	author: ChatAuthor;
	side: BubbleSide;
	msgs: ChatMessage[];
	showServer: boolean;
	canModerate: boolean;
	onDelete: (id: string) => void;
	emotes: Record<string, string>;
	size?: BubbleSize;
}) {
	const [first] = msgs;
	const last = msgs.at(-1);
	if (!(first && last)) {
		return null;
	}
	const own = side === "own";
	const s = SIZE[size];
	return (
		<div className={cn("flex flex-col", own ? "items-end" : "items-start")}>
			<div className="flex w-full items-end gap-2">
				{own ? null : (
					// Decorative (the name links to the profile): kept out of the
					// log's spoken text (initials) and the Tab order, but a pointer
					// or long press still opens the profile card.
					<PlayerLink
						aria-hidden="true"
						className="shrink-0"
						steamId={author.steamId}
						tabIndex={-1}
					>
						<AuthorAvatar author={author} size={s.avatar} />
					</PlayerLink>
				)}
				<div
					className={cn(
						"flex min-w-0 flex-col gap-0.5",
						s.column,
						own ? "ml-auto items-end" : "items-start"
					)}
				>
					{own ? null : (
						<NameRow author={author} first={first} showServer={showServer} />
					)}
					{msgs.map((m, i) => (
						<div
							className={cn(
								"group/msg flex max-w-full items-center gap-1",
								own && "flex-row-reverse"
							)}
							key={m.id}
						>
							<p
								className={cn(
									"min-w-0 whitespace-pre-wrap break-words rounded-[20px] leading-snug",
									s.bubble,
									CORNERS[side][bubblePosition(i, msgs.length)],
									own ? "bg-brand text-brand-foreground" : "bg-tint-strong"
								)}
								title={formatDateTime(m.createdAt)}
							>
								<span className="sr-only">{own ? "You" : author.name}: </span>
								<EmoteText emotes={emotes} text={m.message} />
							</p>
							{canModerate ? (
								<Button
									aria-label="Delete message"
									className="shrink-0 rounded-full text-muted-foreground opacity-0 focus-visible:opacity-100 group-hover/msg:opacity-100"
									onClick={() => onDelete(m.id)}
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
			<span aria-hidden="true" className={cn("mt-1 px-1", own ? "" : s.indent)}>
				<RelativeTime
					className="text-muted-foreground text-xs"
					date={last.createdAt}
					withTitle
				/>
			</span>
		</div>
	);
}

/** "Name joined Server." as a small centred line. */
export function PresenceLine({ ev }: { ev: ChatPresence }) {
	const verb = ev.kind === "join" ? "joined" : "left";
	return (
		<p className="flex items-center justify-center gap-1.5 text-center text-muted-foreground text-xs">
			<span aria-hidden="true">
				<AuthorAvatar author={ev.author} className="size-4" size="sm" />
			</span>
			{ev.author.name} {verb}
			{ev.serverName ? ` ${ev.serverName}` : ""}.
		</p>
	);
}

/** Where the unread messages start: a thin centred label, no rule. */
export function NewMessagesMarker() {
	return (
		<p className="mx-auto w-fit rounded-full bg-brand/15 px-3 py-0.5 font-semibold text-brand-text text-xs">
			New messages
		</p>
	);
}
