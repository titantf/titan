"use client";

import { ArrowLeftRightIcon, ArrowUpDownIcon, LockIcon } from "lucide-react";

import { sideMarks } from "./table-view";
import type { TradeState } from "./trade-machine";
import { allowed } from "./trade-machine";
import { TradeSide } from "./trade-side";
import type { LiveTradeSession } from "./types";
import { otherSeat } from "./types";

/**
 * The table: the viewer's side and the other player's side, each in its
 * team colour. Side by side on a wide screen (yours on the left); on a
 * phone theirs sits on top, across the table from you, and yours below it
 * next to your inventory.
 */
export function TradeTable({
	now,
	onRemove,
	session,
	trade,
}: {
	now: number;
	onRemove: (id: string) => void;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const { you } = session;
	const them = otherSeat(you);
	const review = trade.phase === "review";
	const canEdit = allowed(trade, you, now).edit && !review;
	return (
		<div className="relative grid gap-3 md:grid-cols-2 md:gap-4">
			<TradeSide
				className="md:order-2"
				marks={sideMarks(trade, them, you, now)}
				now={now}
				rows={review}
				seat={them}
				session={session}
				trade={trade}
			/>
			<span
				aria-hidden="true"
				className="trade-seam z-10 mx-auto -my-6 flex size-9 items-center justify-center rounded-full text-muted-foreground md:absolute md:top-1/2 md:left-1/2 md:m-0 md:-translate-x-1/2 md:-translate-y-1/2"
			>
				{review ? (
					<LockIcon className="size-4" />
				) : (
					<>
						<ArrowUpDownIcon className="size-4 md:hidden" />
						<ArrowLeftRightIcon className="hidden size-4 md:block" />
					</>
				)}
			</span>
			<TradeSide
				className="md:order-1"
				marks={sideMarks(trade, you, you, now)}
				now={now}
				onRemove={canEdit ? onRemove : undefined}
				rows={review}
				seat={you}
				session={session}
				trade={trade}
			/>
		</div>
	);
}
