"use client";

import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";

import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";

interface ChatRow {
	/** The phrase of a chat bubble: it showed above their head, not in chat. */
	bubble: boolean;
	createdAt: string | null;
	id: string;
	map: string;
	message: string;
	server: string;
	/** Team chat: only staff see it on the website. */
	teamOnly: boolean;
}

const SAMPLE_LINES = [
	"gg",
	"anyone want to trade keys?",
	"nice shot, sniper",
	"push the cart please",
	"brb",
	"that was a close round",
];

/** Layout only: a page of chat lines. */
const SAMPLE_CHAT: { items: ChatRow[] } = {
	items: SAMPLE_LINES.map((message, i) => ({
		bubble: false,
		createdAt: new Date(Date.UTC(2026, 11, 10, 12, i * 3)).toISOString(),
		id: `sample-chat-${i}`,
		map: "pl_upward",
		message,
		server: "Titan Payload #1",
		teamOnly: false,
	})),
};

/** Staff-only Chat tab (legacy, disabled for the public): last 50 messages. */
export function ProfileChat({ steamId }: { steamId: string }) {
	const chat = useQuery({
		queryFn: () =>
			api.get<{ items: ChatRow[] }>(`/api/social/profiles/${steamId}/chat`),
		queryKey: ["social", "profile-chat", steamId],
	});
	return (
		<QueryView
			data={chat.data}
			empty={
				<p className="py-6 text-center text-muted-foreground text-sm">
					No messages
				</p>
			}
			error={chat.error}
			errorTitle="Couldn't load chat"
			isEmpty={(page) => page.items.length === 0}
			label="Loading chat"
			loading={chat.isPending}
			onRetry={() => chat.refetch()}
			sample={SAMPLE_CHAT}
		>
			{(page) => (
				<div className="@container">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="@max-2xl:hidden">Server</TableHead>
								<TableHead className="@max-2xl:hidden">Map</TableHead>
								<TableHead className="@max-2xl:hidden">Date</TableHead>
								<TableHead>Message</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{page.items.map((r) => (
								<TableRow key={r.id}>
									<TableCell className="@max-2xl:hidden max-w-40 truncate">
										{r.server}
									</TableCell>
									<TableCell className="@max-2xl:hidden">{r.map}</TableCell>
									<TableCell className="@max-2xl:hidden whitespace-nowrap">
										{r.createdAt ? formatDateTime(r.createdAt) : ""}
									</TableCell>
									<TableCell className="@2xl:w-auto w-full @2xl:max-w-none max-w-0 whitespace-normal break-words">
										{r.message}
										{r.bubble ? (
											<span className="text-muted-foreground">
												{" "}
												(chat bubble)
											</span>
										) : null}
										{r.teamOnly ? (
											<span className="text-muted-foreground">
												{" "}
												(team chat)
											</span>
										) : null}
										{/* A narrow list has no room for these as columns of their own. */}
										<span className="mt-0.5 block @2xl:hidden text-muted-foreground text-xs">
											{r.server} · {r.map}
											{r.createdAt ? ` · ${formatDateTime(r.createdAt)}` : null}
										</span>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			)}
		</QueryView>
	);
}
