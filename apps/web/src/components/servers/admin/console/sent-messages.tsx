"use client";

import type { ConsoleServer } from "@hype/contracts/server-console";
import {
	SERVER_MESSAGE_SHOW_LABELS,
	type ServerMessage,
	type ServerMessageState,
} from "@hype/contracts/server-messages";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { RelativeTime } from "@/components/site/relative-time";

import { LoadError } from "../staff-list-parts";
import { useServerMessages } from "./console-queries";

const STATE: Record<ServerMessageState, { label: string; tone: Tone }> = {
	got: { label: "Got it", tone: "good" },
	missed: { label: "Did not get it", tone: "bad" },
	offline: { label: "Offline, not sent", tone: "neutral" },
	waiting: { label: "On its way", tone: "wait" },
};

/** Servers without the message first: those are what staff look for. */
const ORDER: readonly ServerMessageState[] = [
	"missed",
	"offline",
	"waiting",
	"got",
];

function SentMessage({
	message,
	names,
}: {
	message: ServerMessage;
	names: ReadonlyMap<string, string>;
}) {
	const got = message.servers.filter(({ state }) => state === "got").length;
	const rows = message.servers.toSorted(
		(a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)
	);
	return (
		<li className="space-y-1.5">
			<p className="wrap-anywhere text-sm">{message.text}</p>
			<p className="text-muted-foreground text-sm">
				{SERVER_MESSAGE_SHOW_LABELS[message.show]}, by {message.by},{" "}
				<RelativeTime date={message.at} />
			</p>
			<details className="text-sm" open={got < rows.length}>
				<summary className="w-fit cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
					{got} of {message.servers.length} servers got it
				</summary>
				<ul className="mt-2 space-y-1.5">
					{rows.map(({ id, state }) => (
						<li className="flex items-center justify-between gap-3" key={id}>
							<span className="min-w-0 truncate">
								{names.get(id) ?? "A server that is gone"}
							</span>
							<StatusPill tone={STATE[state].tone}>
								{STATE[state].label}
							</StatusPill>
						</li>
					))}
				</ul>
			</details>
		</li>
	);
}

/** The last messages, and which servers got them. */
export function SentMessages({
	servers,
}: {
	servers: readonly ConsoleServer[];
}) {
	const { data, error, refetch } = useServerMessages();
	if (!data) {
		return error ? (
			<LoadError
				error={error}
				onRetry={() => refetch()}
				title="Could not read the last messages"
			/>
		) : null;
	}
	if (data.messages.length === 0) {
		return null;
	}
	const names = new Map(servers.map((server) => [server.id, server.name]));
	return (
		<section aria-label="Last messages" className="border-border border-t pt-3">
			<h3 className="mb-2 font-medium text-sm">Last messages</h3>
			<ul className="space-y-4">
				{data.messages.map((message) => (
					<SentMessage key={message.id} message={message} names={names} />
				))}
			</ul>
		</section>
	);
}
