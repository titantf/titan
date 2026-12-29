"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { TradeEvent, TradeState } from "@hype/contracts/live-trade-rules";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { SendIcon } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { CurrencyText } from "@/components/core/currency-amount";
import { eventLine } from "./table-view";
import { type LiveTradeSession, otherSeat, type TradeMessage } from "./types";

export const TRADE_CHAT_MAX = 300;

type Entry =
	| { at: number; key: string; kind: "msg"; msg: TradeMessage }
	| { at: number; event: TradeEvent; key: string; kind: "event"; text: string };

/**
 * The table's own chat, for the two players only. What happens on the table
 * is written into it between the messages, so the talk and the changes read
 * as one record ("they said X, then took the item off").
 */
export function TradeChat({
	canChat,
	className,
	messages,
	onSend,
	session,
	trade,
}: {
	canChat: boolean;
	className?: string;
	messages: TradeMessage[];
	onSend: (text: string) => Promise<unknown>;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const [draft, setDraft] = useState("");
	const logRef = useRef<HTMLDivElement>(null);
	const { you } = session;
	const them = otherSeat(you);
	const partner = session.players[them].name;

	const entries = useMemo(() => {
		const name = (id: string) => {
			const entry = session.items[id];
			return entry
				? `${entry.item.quality} ${plainText(entry.item.name)}`
				: "an item";
		};
		const out: Entry[] = messages.map((msg) => ({
			at: msg.at,
			key: msg.id,
			kind: "msg",
			msg,
		}));
		for (const event of trade.events) {
			const text = eventLine(event, you, partner, name);
			if (text) {
				out.push({
					at: event.at,
					event,
					key: `e${event.id}`,
					kind: "event",
					text,
				});
			}
		}
		return out.sort((a, b) => a.at - b.at);
	}, [messages, trade.events, session.items, you, partner]);

	const author = (msg: TradeMessage) => (msg.seat === you ? "You" : partner);

	// Keep the newest line in view, like every chat.
	const count = entries.length;
	useEffect(() => {
		const log = logRef.current;
		if (log && count > 0) {
			log.scrollTop = log.scrollHeight;
		}
	}, [count]);

	const submit = (e: FormEvent) => {
		e.preventDefault();
		const text = draft.trim().slice(0, TRADE_CHAT_MAX);
		if (text) {
			setDraft("");
			// A line that did not go through is put back, before what was typed since.
			onSend(text).catch(() =>
				setDraft((now) =>
					(now ? `${text} ${now}` : text).slice(0, TRADE_CHAT_MAX)
				)
			);
		}
	};

	return (
		<section
			aria-labelledby="trade-chat-title"
			className={cn(
				"flex flex-col overflow-hidden rounded-2xl bg-card",
				className
			)}
		>
			<div className="flex min-h-12 items-baseline gap-2 border-b px-3 py-3 sm:px-4">
				<h2 className="font-semibold text-sm" id="trade-chat-title">
					Chat
				</h2>
				<span className="truncate text-muted-foreground text-xs">
					Only you and {partner} see this
				</span>
			</div>
			<div
				aria-label={`Chat with ${partner} and what happened on the table`}
				className="h-64 space-y-2 overflow-y-auto px-3 py-3 sm:px-4 lg:h-0 lg:min-h-48 lg:flex-1 lg:basis-0"
				ref={logRef}
				role="log"
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling log must be reachable by keyboard
				tabIndex={0}
			>
				{entries.length === 0 ? (
					<p className="pt-8 text-center text-muted-foreground text-sm">
						Say hello, or just start putting items down.
					</p>
				) : null}
				{entries.map((entry) =>
					entry.kind === "event" ? (
						<p
							className="flex items-start gap-2 text-muted-foreground text-xs"
							data-team={entry.event.seat ?? undefined}
							key={entry.key}
						>
							<span
								aria-hidden="true"
								className={cn(
									"mt-1 size-2 shrink-0 rounded-full",
									entry.event.seat ? "trade-team-fill" : "bg-muted-foreground"
								)}
							/>
							<span>
								<CurrencyText>{entry.text}</CurrencyText>
							</span>
						</p>
					) : (
						<div
							className={cn(
								"flex",
								entry.msg.seat === you ? "justify-end" : "justify-start"
							)}
							data-team={entry.msg.seat}
							key={entry.key}
						>
							<p className="trade-team-tint max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-1.5 text-sm">
								<span className="sr-only">{author(entry.msg)}: </span>
								{entry.msg.text}
							</p>
						</div>
					)
				)}
				{trade.sides[them].presence === "typing" ? (
					<p className="text-muted-foreground text-xs">{partner} is typing…</p>
				) : null}
			</div>
			<form
				className="flex gap-2 border-t p-2 sm:p-3"
				data-trade-presence="typing"
				onSubmit={submit}
			>
				<Input
					aria-label={`Message to ${partner}`}
					disabled={!canChat}
					maxLength={TRADE_CHAT_MAX}
					onChange={(e) => setDraft(e.target.value)}
					placeholder={canChat ? "Message" : "The table is closed"}
					value={draft}
				/>
				<Button
					aria-label="Send message"
					disabled={!canChat}
					size="icon"
					type="submit"
					variant="outline"
				>
					<SendIcon />
				</Button>
			</form>
		</section>
	);
}
