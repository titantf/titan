"use client";

import type { Party } from "@hype/contracts/party";
import { PARTY_CHAT_MAX } from "@hype/contracts/party-limits";
import { SheetFooter } from "@hype/ui/components/sheet-parts";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useRef } from "react";

import { MessageBox } from "@/components/chat/message-box";
import { MessageGroup } from "@/components/chat/message-bubbles";
import { QueryError } from "@/components/site/query-state";
import { PlayerLink } from "@/components/social/profile-hover";
import { useOnScreen } from "@/hooks/use-on-screen";
import { useAttemptKey } from "@/lib/attempt-keys";

import {
	chatRows,
	type PartyChatRow,
	type PartyHappening,
} from "./party-chat-model";
import {
	usePartyChat,
	useReadPartyChat,
	useWriteToParty,
} from "./use-party-chat";

/** The counter shows from here on. */
const NEAR_LIMIT = PARTY_CHAT_MAX - 60;

/* Nobody moderates a party's chat: the leader can remove a member. */
const noDelete = () => undefined;

function Happening({ row }: { row: PartyHappening }) {
	return (
		<p className="text-center text-muted-foreground text-xs">
			{row.mine ? (
				"You"
			) : (
				<PlayerLink
					className="font-medium text-foreground hover:underline"
					steamId={row.author.steamId}
					tapOpensCard
				>
					{row.author.name}
				</PlayerLink>
			)}{" "}
			<span className="[overflow-wrap:anywhere]">{row.text}</span>
		</p>
	);
}

const Row = ({
	emotes,
	row,
}: {
	emotes: Record<string, string>;
	row: PartyChatRow;
}) =>
	row.kind === "happening" ? (
		<Happening row={row} />
	) : (
		<MessageGroup
			author={row.author}
			canModerate={false}
			emotes={emotes}
			msgs={row.msgs}
			onDelete={noDelete}
			showServer={false}
			side={row.side}
			size="compact"
		/>
	);

/**
 * What the party says (#2202), the newest at the bottom, with the message box
 * under it. The lines take the height they are given and scroll inside.
 */
export function PartyChat({
	className,
	linesClassName,
	party,
}: {
	className?: string;
	linesClassName?: string;
	party: Party;
}) {
	const { onScreen, ref } = useOnScreen<HTMLDivElement>();
	const lines = useRef<HTMLElement>(null);
	const { data, error, refetch } = usePartyChat(party.id, onScreen);
	const send = useWriteToParty(party.id);
	const attempt = useAttemptKey();
	useReadPartyChat(party, data, onScreen);

	const inside = () => {
		if (data) {
			const rows = chatRows(data.items);
			return (
				<div
					aria-live="polite"
					aria-relevant="additions"
					className="space-y-3 py-3"
					role="log"
				>
					{data.items.some(({ kind }) => kind === "text") ? null : (
						<p className="text-balance text-center text-muted-foreground text-sm">
							Say hello. Only your party reads this.
						</p>
					)}
					{rows.map((row) => (
						<Row emotes={data.emotes} key={row.id} row={row} />
					))}
				</div>
			);
		}
		return error ? (
			<QueryError
				className="my-auto"
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load the chat"
			/>
		) : (
			<Spinner className="m-auto" />
		);
	};

	return (
		<div className={cn("flex min-h-0 flex-col", className)} ref={ref}>
			<section
				aria-label="Messages"
				className={cn(
					"flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain px-3",
					linesClassName
				)}
				ref={lines}
				// Keyboards scroll it with the arrow keys, also without a button in it.
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region
				tabIndex={0}
			>
				{inside()}
			</section>
			<SheetFooter className="bg-transparent px-0 pt-0">
				<MessageBox
					busy={send.isPending}
					chat={`party:${party.id}`}
					countFrom={NEAR_LIMIT}
					label="Message to your party"
					maxLength={PARTY_CHAT_MAX}
					mentions={false}
					onSend={(text) => {
						// Your own message is always in view.
						lines.current?.scrollTo({ top: 0 });
						return send.mutateAsync(
							{ key: attempt.keyFor({ party: party.id, text }), text },
							{
								// Sent again, the text keeps this attempt's key, so a message
								// that did arrive is not sent twice.
								onError: (failed) => attempt.settle(failed),
								onSuccess: () => attempt.reset(),
							}
						);
					}}
					placeholder="Message your party"
					size="compact"
				/>
			</SheetFooter>
		</div>
	);
}
