"use client";

// Your conversations, in the sidebar that Chat and Messages share: the guild
// chat and your groups (#1964), then one row per player you wrote with (#249),
// the latest message first. A row opens the conversation at its own address.
import { Button } from "@hype/ui/components/button";
import { SettingsIcon, SquarePenIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode, Ref } from "react";

import { PlayerName } from "@/components/flair/player-name";
import { MoreSkeleton } from "@/components/site/load-more";
import { QueryError, QueryView } from "@/components/site/query-state";
import { AuthorAvatar } from "@/components/social/author";
import { RoleMarks } from "@/components/social/role-mark";

import { ChatRow, LastMessage } from "./chat-row";
import { GroupChats } from "./groups/group-chats";
import type { ChatListView } from "./groups/group-queries";
import { NewGroupButton } from "./groups/new-group-button";
import {
	emotesOf,
	type InboxPage,
	type InboxRow,
	useInbox,
} from "./message-queries";
import { SAMPLE_INBOX } from "./message-samples";
import { NewMessageButton } from "./new-message-button";

function PlayerRow({
	active,
	emotes,
	row: { last, player, unread },
}: {
	active: boolean;
	emotes: Record<string, string>;
	row: InboxRow;
}) {
	const router = useRouter();
	return (
		<ChatRow
			active={active}
			at={last.at}
			avatar={<AuthorAvatar author={player} className="size-11" />}
			href={`/messages/${player.steamId}`}
			marks={<RoleMarks player={player} />}
			menu={{
				rows: () => [
					{
						id: "open",
						label: "Open chat",
						run: () => router.push(`/messages/${player.steamId}` as Route),
					},
					{
						id: "profile",
						label: "View profile",
						run: () => router.push(`/u/${player.steamId}` as Route),
					},
				],
				title: player.name,
			}}
			name={
				<PlayerName
					birthday={player.birthday}
					flair={player.flair}
					line
					nameColor={player.nameColor}
					steamId={player.steamId}
					tags={player.tags}
					title={player.title}
				>
					{player.name}
				</PlayerName>
			}
			preview={
				<LastMessage
					emotes={emotes}
					from={last.mine ? "You" : null}
					text={last.text}
				/>
			}
			unread={unread}
		/>
	);
}

function HeadLink({
	children,
	href,
	label,
}: {
	children: ReactNode;
	href: "/settings/privacy";
	label: string;
}) {
	return (
		<Button
			aria-label={label}
			className="rounded-full"
			nativeButton={false}
			render={<Link href={href} />}
			size="icon"
			title={label}
			variant="ghost"
		>
			{children}
		</Button>
	);
}

export function Inbox({
	activeChat,
	activePlayer,
	initial,
	q,
	ref,
}: {
	/** `guild` or the id of the open group chat. */
	activeChat: string | null;
	/** SteamID64 of the open conversation. */
	activePlayer: string | null;
	/** What the page read, for the first paint. */
	initial?: { chats?: ChatListView; inbox?: InboxPage };
	/** Shows only the chats and players with this in their name. */
	q: string;
	ref: Ref<HTMLElement>;
}) {
	const list = useInbox(initial?.inbox);
	const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
	const emotes = emotesOf(list.data?.pages);
	const word = q.toLowerCase();
	const shown = rows.filter(({ player }) =>
		player.name.toLowerCase().includes(word)
	);
	return (
		<section aria-labelledby="chat-players" className="pt-3" ref={ref}>
			{/* In a narrow list the buttons go under the title. */}
			<div className="flex flex-wrap items-center gap-1 px-3 pb-1">
				<h3
					className="mr-auto font-display font-extrabold text-lg uppercase leading-none"
					id="chat-players"
				>
					Messages
				</h3>
				<div className="flex items-center gap-1">
					<NewGroupButton />
					<NewMessageButton
						aria-label="New message"
						className="rounded-full"
						size="icon"
						title="New message"
						variant="ghost"
					>
						<SquarePenIcon />
					</NewMessageButton>
					<HeadLink href="/settings/privacy" label="Who can write to me">
						<SettingsIcon />
					</HeadLink>
				</div>
			</div>
			<GroupChats active={activeChat} initial={initial?.chats} q={q} />
			<QueryView
				data={list.data ? shown : undefined}
				empty={
					<p className="px-3 py-6 text-center text-muted-foreground text-sm">
						{q
							? "No player you wrote with matches that search."
							: "No messages yet. Press New message to write to a player."}
					</p>
				}
				error={list.data ? null : list.error}
				errorTitle="Couldn't load your messages"
				// A page can come back without rows (deleted accounts) and still have
				// a next one: then "Load more" shows, not the empty state.
				isEmpty={(loaded) => loaded.length === 0 && !list.hasNextPage}
				label="Loading your messages"
				loading={list.isPending}
				onRetry={() => list.refetch()}
				sample={SAMPLE_INBOX}
			>
				{(loaded) => (
					<div>
						<ul aria-label="Players" className="space-y-0.5">
							{loaded.map((row) => (
								<PlayerRow
									active={row.player.steamId === activePlayer}
									emotes={emotes}
									key={row.player.steamId}
									row={row}
								/>
							))}
						</ul>
						{list.isFetchingNextPage ? (
							<div className="pt-2">
								<MoreSkeleton className="h-16 rounded-2xl" />
							</div>
						) : null}
						{list.isFetchNextPageError && !list.isFetchingNextPage ? (
							<div className="py-3">
								<QueryError
									error={list.error}
									onRetry={() => list.fetchNextPage()}
									title="Couldn't load more messages"
								/>
							</div>
						) : null}
						{list.hasNextPage &&
						!(list.isFetchingNextPage || list.isFetchNextPageError) ? (
							<div className="flex justify-center py-3">
								<Button
									onClick={() => list.fetchNextPage()}
									size="sm"
									variant="outline"
								>
									Load more
								</Button>
							</div>
						) : null}
					</div>
				)}
			</QueryView>
		</section>
	);
}
