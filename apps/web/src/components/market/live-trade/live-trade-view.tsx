"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	allowed,
	inviteLeft,
	isLive,
	type TradeState,
	type ViewerAction,
} from "@hype/contracts/live-trade-rules";
import { cn } from "@hype/ui/lib/utils";
import { useEffect, useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { TradeTaxNote } from "@/components/market/trade-tax-note";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { announce } from "@/lib/a11y";
import { ReviewPanel } from "./review-panel";
import { eventLine } from "./table-view";
import { TradeActions } from "./trade-actions";
import { TradeChat } from "./trade-chat";
import { TradeDone, TradeEnded } from "./trade-ending";
import { TradeInventory } from "./trade-inventory-lazy";
import { InviteCard, InviteWaiting } from "./trade-invite";
import { CalmNotices, swapsToCheck } from "./trade-notices";
import { TradeTable } from "./trade-table";
import { type LiveTradeSession, otherSeat, type TradeMessage } from "./types";

type Pane = "main" | "chat";

/** Phone only: the inventory (or the review) and the chat share one slot. */
function PaneSwitch({
	mainLabel,
	onChange,
	pane,
	unread,
}: {
	mainLabel: string;
	onChange: (pane: Pane) => void;
	pane: Pane;
	unread: number;
}) {
	const tab = (value: Pane, label: string, badge = 0) => (
		<button
			aria-pressed={pane === value}
			className={cn(
				"flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg font-medium text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
				pane === value ? "bg-card shadow-sm" : "text-muted-foreground"
			)}
			onClick={() => onChange(value)}
			type="button"
		>
			{label}
			{badge > 0 ? (
				<span className="rounded-full bg-foreground px-1.5 text-[11px] text-background tabular-nums">
					{badge}
					<span className="sr-only"> new</span>
				</span>
			) : null}
		</button>
	);
	return (
		<div className="flex gap-1 rounded-xl bg-tint p-1 lg:hidden">
			{tab("main", mainLabel)}
			{tab("chat", "Chat", unread)}
		</div>
	);
}

/**
 * A live trade from invite to ending. It only draws what it is given: the
 * session (who, inventory), the trade state, the chat and the clock. Every
 * press goes out through `onAction`; the server answers with a new state.
 */
export function LiveTradeView({
	messages,
	now,
	onAction,
	onAgain,
	onSend,
	session,
	trade,
}: {
	messages: TradeMessage[];
	/** The shared clock in ms (server time), for countdowns and highlights. */
	now: number;
	onAction: (action: ViewerAction) => void;
	/** Invite the same player again, after an ending. */
	onAgain?: () => void;
	onSend: (text: string) => Promise<unknown>;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const { you } = session;
	const them = otherSeat(you);
	const partner = session.players[them].name;
	const live = isLive(trade);
	const review = trade.phase === "review";
	const can = allowed(trade, you, now);

	const [pane, setPane] = useState<Pane>("main");
	const theirMessages = messages.filter((m) => m.seat === them).length;
	const [readCount, setReadCount] = useState(theirMessages);
	if (pane === "chat" && readCount !== theirMessages) {
		setReadCount(theirMessages);
	}

	// Screen readers hear what the other player does, as it happens.
	const last = trade.events.at(-1);
	const { items } = session;
	useEffect(() => {
		if (!last || last.seat === you) {
			return;
		}
		const name = (id: string) => plainText(items[id]?.item.name) || "an item";
		const line = eventLine(last, you, partner, name);
		if (line) {
			announce(line);
		}
	}, [last, you, partner, items]);

	return (
		<PageContainer className="space-y-4">
			<BackLink href="/trading">Trade offers</BackLink>
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="min-w-0 space-y-1">
					<h1 className="font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
						Live trade
					</h1>
					<p className="text-muted-foreground text-sm">
						With {partner}, #{session.ref}.
						{live
							? " Nothing is held while you trade: items and credits move only when you both confirm."
							: ""}
					</p>
				</div>
				{live ? (
					<ConfirmButton
						confirmLabel="Cancel trade"
						description={`The table closes for you and ${partner}. Nothing moves.`}
						destructive
						disabled={!can.cancel}
						onConfirm={() => onAction({ type: "cancel" })}
						title="Cancel this trade?"
					>
						Cancel trade
					</ConfirmButton>
				) : null}
			</div>

			{trade.phase === "invited" && you === "blu" ? (
				<InviteCard
					className="max-w-md"
					from={session.players[them]}
					left={inviteLeft(trade, now)}
					now={now}
					onAnswer={(type) => onAction({ type })}
				/>
			) : null}
			{trade.phase === "invited" && you === "red" ? (
				<InviteWaiting
					now={now}
					onAction={onAction}
					session={session}
					trade={trade}
				/>
			) : null}
			{trade.phase === "completed" ? (
				<TradeDone onAgain={onAgain} session={session} trade={trade} />
			) : null}
			{trade.phase === "ended" ? (
				<TradeEnded onAgain={onAgain} session={session} trade={trade} />
			) : null}

			{live ? (
				<>
					<TradeTable
						now={now}
						onRemove={(itemId) => onAction({ itemId, type: "remove_item" })}
						session={session}
						trade={trade}
					/>
					<div className="space-y-1">
						<TradeTaxNote
							amounts={trade.sides[them]}
							percent={session.taxPercent}
							receiver="You get"
						/>
						<TradeTaxNote
							amounts={trade.sides[you]}
							percent={session.taxPercent}
							receiver={`${partner} gets`}
						/>
					</div>
					<p className="text-muted-foreground text-xs">
						Values are estimates: an item counts at the median of its recent
						market sales, else its cheapest listing, else its shop price. Gems
						count at $0.30 each. Items with no price are not counted.
					</p>
					<CalmNotices now={now} session={session} trade={trade} />
					<PaneSwitch
						mainLabel={review ? "Review" : "Your inventory"}
						onChange={setPane}
						pane={pane}
						unread={theirMessages - readCount}
					/>
					<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
						<div className={cn(pane === "chat" && "max-lg:hidden")}>
							{review ? (
								<ReviewPanel now={now} session={session} trade={trade} />
							) : (
								<TradeInventory
									canEdit={can.edit}
									onAction={onAction}
									session={session}
									trade={trade}
								/>
							)}
						</div>
						<TradeChat
							canChat={live}
							className={cn(pane === "main" && "max-lg:hidden")}
							messages={messages}
							onSend={onSend}
							session={session}
							trade={trade}
						/>
					</div>
					<TradeActions
						now={now}
						onAction={onAction}
						session={session}
						swaps={swapsToCheck(trade, session)}
						trade={trade}
					/>
				</>
			) : null}
		</PageContainer>
	);
}
