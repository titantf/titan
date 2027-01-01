"use client";

// The chats of several players in the sidebar (#1964): invites first, then the
// guild chat, then the groups, the latest message first.
import type { Route } from "next";
import { useRouter } from "next/navigation";

import { QueryError } from "@/components/site/query-state";
import { SampleSkeleton } from "@/components/site/skullet";

import { ChatRow, LastMessage } from "../chat-row";
import { GroupAvatar } from "./group-avatar";
import { GroupInvite } from "./group-invite";
import {
	type ChatListView,
	type ChatRowView,
	useGroupChats,
} from "./group-queries";
import { SAMPLE_CHAT_ROWS } from "./group-samples";
import { chatAddress } from "./group-text";

function Preview({
	emotes,
	last,
}: {
	emotes: Record<string, string>;
	last: ChatRowView["last"];
}) {
	if (!last) {
		return "No messages yet";
	}
	if (last.removed) {
		return "Message removed";
	}
	return (
		<LastMessage
			emotes={emotes}
			from={last.mine ? "You" : (last.sender?.name ?? "Deleted player")}
			text={last.text}
		/>
	);
}

function GroupRows({
	active,
	emotes,
	rows,
}: {
	active: string | null;
	emotes: Record<string, string>;
	rows: ChatRowView[];
}) {
	const router = useRouter();
	return (
		<ul aria-label="Guild and group chats" className="space-y-0.5 pb-0.5">
			{rows.map((row) => (
				<ChatRow
					active={row.ref === active}
					at={row.last?.at ?? null}
					avatar={<GroupAvatar chat={row} />}
					href={chatAddress(row.ref)}
					key={row.id}
					kind={row.kind === "guild" ? "Guild" : "Group"}
					menu={{
						rows: () => [
							{
								id: "open",
								label: "Open chat",
								run: () => router.push(chatAddress(row.ref) as Route),
							},
						],
						title: row.name,
					}}
					muted={row.muted}
					name={row.name}
					preview={<Preview emotes={emotes} last={row.last} />}
					unread={row.unread}
				/>
			))}
		</ul>
	);
}

export function GroupChats({
	active,
	initial,
	q,
}: {
	/** `guild` or the id of the open chat. */
	active: string | null;
	/** What the page read, for the first paint. */
	initial?: ChatListView;
	/** Shows only the chats with this in their name. */
	q: string;
}) {
	const list = useGroupChats(initial);
	const { data } = list;
	if (!data) {
		return list.error ? (
			<QueryError
				className="mb-2 border border-dashed py-4"
				error={list.error}
				onRetry={() => list.refetch()}
				title="Couldn't load your group chats"
			/>
		) : (
			<SampleSkeleton id="group-chats" label="Loading your group chats">
				<GroupRows active={null} emotes={{}} rows={SAMPLE_CHAT_ROWS} />
			</SampleSkeleton>
		);
	}
	const word = q.toLowerCase();
	const matches = ({ name }: { name: string }) =>
		name.toLowerCase().includes(word);
	const invites = data.invites.filter(matches);
	const rows = [...(data.guild ? [data.guild] : []), ...data.groups].filter(
		matches
	);
	return (
		<>
			{invites.length > 0 ? (
				<ul aria-label="Group invites" className="space-y-1 pb-1">
					{invites.map((invite) => (
						<li key={invite.id}>
							<GroupInvite invite={invite} />
						</li>
					))}
				</ul>
			) : null}
			{rows.length > 0 ? (
				<GroupRows active={active} emotes={data.emotes} rows={rows} />
			) : null}
		</>
	);
}
