"use client";

import {
	graceLeft,
	idleLeft,
	type TradeState,
} from "@hype/contracts/live-trade-rules";
import { Button } from "@hype/ui/components/button";
import {
	ClockIcon,
	LogOutIcon,
	RotateCcwIcon,
	ScaleIcon,
	TriangleAlertIcon,
} from "lucide-react";
import { CurrencyText } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import { countLabel, formatCredits } from "@/lib/format";
import { fullName, Notice, SwapRow } from "./notice-parts";
import {
	changedSinceReady,
	clearedByServer,
	clearedNotice,
	formatClock,
} from "./table-view";
import { findSwaps, type Swap, type ValueGap, valueGap } from "./trade-safety";
import { type LiveTradeSession, otherSeat } from "./types";

/** The words for what changed on the other side since the viewer's Ready. */
function changeWords(
	trade: TradeState,
	session: LiveTradeSession
): string | null {
	const diff = changedSinceReady(trade, session.you);
	if (!diff) {
		return null;
	}
	const parts: string[] = [];
	const name = (id: string) => fullName(session.items[id]);
	if (diff.removed.length > 0) {
		parts.push(`took off ${diff.removed.map(name).join(", ")}`);
	}
	if (diff.added.length > 0) {
		parts.push(`put down ${diff.added.map(name).join(", ")}`);
	}
	if (diff.credits) {
		parts.push(
			`changed credits from ${formatCredits(diff.credits[0], { unit: true })} to ${formatCredits(diff.credits[1], { unit: true })}`
		);
	}
	if (diff.gems) {
		parts.push(
			`changed gems from ${countLabel(diff.gems[0], "gem")} to ${countLabel(diff.gems[1], "gem")}`
		);
	}
	return parts.join(", ");
}

/** The swaps the viewer must look at before pressing Ready again. */
export function swapsToCheck(
	trade: TradeState,
	session: LiveTradeSession
): Swap[] {
	const me = trade.sides[session.you];
	return me.sawAtReady && !me.ready
		? findSwaps(
				me.sawAtReady,
				trade.sides[otherSeat(session.you)],
				session.items
			)
		: [];
}

function GotIt({ onDismiss }: { onDismiss: () => void }) {
	return (
		<Button onClick={onDismiss} size="sm" variant="outline">
			Got it
		</Button>
	);
}

/**
 * Names the urgent notice that is up right now, or null when there is none.
 * A new clearing or a new absence gets a new key, so a notice the player
 * folded away comes back when something else happens.
 */
export function urgentKey(
	trade: TradeState,
	session: LiveTradeSession
): string | null {
	const cleared = clearedNotice(trade, session.you);
	if (cleared) {
		return `cleared-${cleared.id}`;
	}
	const { goneAt } = trade.sides[otherSeat(session.you)];
	return goneAt === null ? null : `gone-${goneAt}`;
}

/**
 * What needs the viewer's eyes before the next press: a swapped look-alike,
 * Ready cleared, the other player gone. It rides on the action bar, so it
 * is in view next to the Ready button and moves nothing on the table.
 */
export function UrgentNotices({
	now,
	onDismiss,
	session,
	trade,
}: {
	now: number;
	/** "Got it": the notice folds away until the next thing happens. */
	onDismiss: () => void;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const { you } = session;
	const them = otherSeat(you);
	const partner = session.players[them].name;
	const swaps = swapsToCheck(trade, session);
	const cleared = clearedNotice(trade, you);
	const grace = graceLeft(trade, them, now);
	let clearedText = cleared
		? clearedByServer(trade, cleared.id, you, partner, (id) =>
				fullName(session.items[id])
			)
		: "";
	if (cleared?.seat === you) {
		clearedText = "You changed your side.";
	} else if (cleared?.seat === them) {
		clearedText = `${partner} ${changeWords(trade, session) ?? "changed their side"}.`;
	}
	if (swaps.length > 0) {
		return (
			<Notice
				icon={TriangleAlertIcon}
				live
				title={`${partner} swapped ${countLabel(swaps.length, "item")} after you pressed Ready`}
				tone="danger"
			>
				<ul className="space-y-2">
					{swaps.map((swap) => (
						<SwapRow items={session.items} key={swap.added} swap={swap} />
					))}
				</ul>
				<p>Ready was cleared for both of you.</p>
				<GotIt onDismiss={onDismiss} />
			</Notice>
		);
	}
	if (cleared) {
		return (
			<Notice
				icon={RotateCcwIcon}
				live
				title="Ready was cleared for both of you"
				tone="warn"
			>
				<p>
					<CurrencyText>{clearedText}</CurrencyText> Check both sides again,
					then press Ready.
				</p>
				<GotIt onDismiss={onDismiss} />
			</Notice>
		);
	}
	if (grace !== null) {
		return (
			<Notice icon={LogOutIcon} title={`${partner} left the table`} tone="warn">
				<p>
					If they are not back in{" "}
					<span className="font-semibold tabular-nums">
						{formatClock(grace)}
					</span>
					, the trade is cancelled. Nothing moves while they are away.
				</p>
				<GotIt onDismiss={onDismiss} />
			</Notice>
		);
	}
	return null;
}

/** One side is worth much more than the other, or may be. */
function GapNotices({ gap, partner }: { gap: ValueGap; partner: string }) {
	const { listed, unpriced } = gap.get;
	return (
		<>
			{gap.level === "nothing_back" ? (
				<Notice icon={ScaleIcon} title="You get nothing back" tone="warn">
					<p>
						{partner}'s side is empty. If you confirm, this is a gift of about{" "}
						<Credits cents={gap.give.total} />.
					</p>
				</Notice>
			) : null}
			{gap.level === "uneven" ? (
				<Notice
					icon={ScaleIcon}
					title={`You give about ${formatCredits(gap.gap, { unit: true })} more than you get`}
					tone="warn"
				>
					<p>
						Your side is worth about <Credits cents={gap.give.total} />,{" "}
						{partner}
						's about <Credits cents={gap.get.total} />.
						{unpriced > 0
							? ` ${countLabel(unpriced, "item")} on their side ${unpriced === 1 ? "has" : "have"} no market price and ${unpriced === 1 ? "is" : "are"} not counted.`
							: ""}
						{listed > 0
							? ` ${countLabel(listed, "item")} on their side ${listed === 1 ? "counts" : "count"} at an asking price, not at what anybody paid.`
							: ""}
					</p>
				</Notice>
			) : null}
			{gap.level === "asking_price" ? (
				<Notice
					icon={ScaleIcon}
					title="What you get may be worth much less"
					tone="warn"
				>
					<p>
						{countLabel(listed, "item")} on {partner}'s side{" "}
						{listed === 1 ? "counts" : "count"} at an asking price: what one
						seller wants, not what anybody paid. Without{" "}
						{listed === 1 ? "it" : "them"} you give about{" "}
						<Credits cents={gap.gapWithoutAsked} /> more than you get.
					</p>
				</Notice>
			) : null}
		</>
	);
}

/**
 * Standing facts about the trade as it is: one side worth much more than
 * the other, a table about to time out. Plain numbers, no lecture.
 */
export function CalmNotices({
	now,
	session,
	trade,
}: {
	now: number;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const { you } = session;
	const them = otherSeat(you);
	const partner = session.players[them].name;
	const idle = idleLeft(trade, now);
	return (
		<div className="space-y-2 empty:hidden">
			<GapNotices
				gap={valueGap(trade.sides[you], trade.sides[them], session.items)}
				partner={partner}
			/>
			{idle < 60_000 && trade.sides[them].presence !== "gone" ? (
				<Notice
					icon={ClockIcon}
					title="This table is about to close"
					tone="info"
				>
					<p>
						Nobody has done anything for a while. It closes in{" "}
						<span className="font-semibold tabular-nums">
							{formatClock(idle)}
						</span>{" "}
						unless one of you changes something or sends a message.
					</p>
				</Notice>
			) : null}
		</div>
	);
}
