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
	createdAt: string | null;
	id: string;
	map: string;
	message: string;
	server: string;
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
		createdAt: new Date(Date.UTC(2026, 11, 10, 12, i * 3)).toISOString(),
		id: `sample-chat-${i}`,
		map: "pl_upward",
		message,
		server: "Titan Payload #1",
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
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Server</TableHead>
							<TableHead>Map</TableHead>
							<TableHead>Date</TableHead>
							<TableHead>Message</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{page.items.map((r) => (
							<TableRow key={r.id}>
								<TableCell className="max-w-40 truncate">{r.server}</TableCell>
								<TableCell>{r.map}</TableCell>
								<TableCell className="whitespace-nowrap">
									{r.createdAt ? formatDateTime(r.createdAt) : ""}
								</TableCell>
								<TableCell className="whitespace-normal">{r.message}</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			)}
		</QueryView>
	);
}
