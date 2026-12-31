"use client";

// One conversation in the sidebar that Chat and Messages share, laid out like
// a channel's row (ChannelRow): a player, the guild chat or a group.
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import { BellOffIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { EmoteText } from "@/components/chat/emote-text";
import { type OwnMenuRow, useOwnMenu } from "@/components/site/own-menu";
import { RelativeTime } from "@/components/site/relative-time";

/** The start of the newest message, and who wrote it. */
export function LastMessage({
	emotes,
	from,
	text,
}: {
	emotes: Record<string, string>;
	/** Null in a private conversation, where it is the other player. */
	from: string | null;
	text: string;
}) {
	return (
		<>
			{from ? `${from}: ` : null}
			<EmoteText emotes={emotes} imageClassName="size-4" text={text} />
		</>
	);
}

export function ChatRow({
	active,
	at,
	avatar,
	href,
	kind,
	marks,
	menu,
	muted = false,
	name,
	preview,
	unread,
}: {
	active: boolean;
	/** When the newest message was sent. */
	at: string | null;
	avatar: ReactNode;
	href: string;
	/** What kind of chat it is; it leaves when the name needs the room. */
	kind?: string;
	/** Behind the name, never cut: a role. */
	marks?: ReactNode;
	/** The app's own right-click menu: its title, and its rows. */
	menu: { rows: () => OwnMenuRow[]; title: string };
	/** The viewer turned its notifications off. */
	muted?: boolean;
	name: ReactNode;
	preview: ReactNode;
	unread: number;
}) {
	const isNew = unread > 0;
	const ownMenu = useOwnMenu();
	return (
		<li>
			<Link
				aria-current={active ? "page" : undefined}
				className={cn(
					"flex items-center gap-3 rounded-2xl px-3 py-2.5 outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring",
					active && "bg-tint"
				)}
				data-chat-player
				href={href as Route}
				onContextMenu={ownMenu?.(menu.rows, menu.title)}
			>
				{avatar}
				<span className="min-w-0 flex-1">
					<span className="flex items-center gap-1.5">
						{/* The kind wraps out of sight before the name is cut. */}
						<span className="flex h-[1lh] min-w-0 flex-wrap items-baseline gap-1.5 overflow-hidden text-[15px]">
							<span className="max-w-full truncate font-bold">{name}</span>
							{kind ? (
								<span className="text-muted-foreground text-xs">{kind}</span>
							) : null}
						</span>
						{marks}
						{muted ? (
							<span className="shrink-0 text-muted-foreground">
								<BellOffIcon aria-hidden="true" className="size-3.5" />
								<span className="sr-only">Notifications off</span>
							</span>
						) : null}
						{at ? (
							<RelativeTime
								className="ml-auto shrink-0 text-muted-foreground text-xs"
								date={at}
								past
								short
								withTitle
							/>
						) : null}
					</span>
					<span className="mt-0.5 flex items-center gap-2">
						<span
							className={cn(
								"min-w-0 flex-1 truncate text-sm",
								isNew ? "font-medium" : "text-muted-foreground"
							)}
						>
							{preview}
						</span>
						{isNew ? (
							<Badge
								className="shrink-0 tabular-nums"
								variant={muted ? "secondary" : "default"}
							>
								{unread > 99 ? "99+" : String(unread)}
								<span className="sr-only"> unread</span>
							</Badge>
						) : null}
					</span>
				</span>
			</Link>
		</li>
	);
}
