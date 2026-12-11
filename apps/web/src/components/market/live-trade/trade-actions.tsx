"use client";

import { Button } from "@hype/ui/components/button";
import { FieldError } from "@hype/ui/components/field";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { describeSide } from "@/components/market/offer-summary";

import { statusLine } from "./table-view";
import type { TradeState, ViewerAction } from "./trade-machine";
import {
	allowed,
	confirmOpensIn,
	isEmptyTrade,
	REVIEW_COUNTDOWN_MS,
} from "./trade-machine";
import { UrgentNotices, urgentKey } from "./trade-notices";
import type { Swap } from "./trade-safety";
import { TEAM_BUTTON } from "./trade-side";
import type { LiveTradeSession } from "./types";
import { otherSeat } from "./types";

const BIG =
	"h-11 min-w-32 px-5 font-display font-extrabold text-lg uppercase tracking-wide sm:min-w-36";

/** Confirm with its countdown: locked and filling up, then live. */
function ConfirmButton({
	confirmed,
	onConfirm,
	wait,
}: {
	confirmed: boolean;
	onConfirm: () => void;
	/** Milliseconds until Confirm unlocks. */
	wait: number;
}) {
	if (confirmed) {
		return (
			<Button className={BIG} disabled variant="secondary">
				<LockIcon data-icon="inline-start" />
				Confirmed
			</Button>
		);
	}
	const locked = wait > 0;
	return (
		<Button
			className={cn(BIG, TEAM_BUTTON, "relative overflow-hidden")}
			disabled={locked}
			onClick={onConfirm}
		>
			{locked ? (
				<span
					aria-hidden="true"
					className="trade-countdown absolute inset-y-0 left-0 bg-white/30"
					style={{ width: `${100 - (wait / REVIEW_COUNTDOWN_MS) * 100}%` }}
				/>
			) : null}
			<span className="relative tabular-nums">
				{locked ? `Confirm in ${Math.ceil(wait / 1000)}` : "Confirm trade"}
			</span>
		</Button>
	);
}

/**
 * The bar under the table, always in view: where the trade stands, what
 * each side gives, and the one button that moves it on (Ready, then
 * Confirm). Pressing Ready with a swapped look-alike on the table asks once
 * more.
 */
export function TradeActions({
	now,
	onAction,
	session,
	swaps,
	trade,
}: {
	now: number;
	onAction: (action: ViewerAction) => void;
	session: LiveTradeSession;
	/** Look-alike swaps since the viewer's last Ready. */
	swaps: Swap[];
	trade: TradeState;
}) {
	const [emptyError, setEmptyError] = useState(false);
	const [askSwap, setAskSwap] = useState(false);
	const [folded, setFolded] = useState<string | null>(null);
	const notice = urgentKey(trade, session);
	const { you } = session;
	const them = otherSeat(you);
	const partner = session.players[them].name;
	const me = trade.sides[you];
	const can = allowed(trade, you, now);
	const review = trade.phase === "review";
	const showError = emptyError && isEmptyTrade(trade);

	// Ready turns into "Not ready", then into Confirm: when the button that
	// had focus is replaced, the new main button takes it (not <body>).
	const barRef = useRef<HTMLDivElement>(null);
	const step = `${review}-${me.ready}-${me.confirmed}`;
	const lastStep = useRef(step);
	useEffect(() => {
		if (lastStep.current === step) {
			return;
		}
		lastStep.current = step;
		const active = document.activeElement;
		if (!active || active === document.body) {
			const buttons = barRef.current?.querySelectorAll<HTMLElement>("button");
			buttons?.[buttons.length - 1]?.focus({ preventScroll: true });
		}
	}, [step]);

	const pressReady = () => {
		if (isEmptyTrade(trade)) {
			setEmptyError(true);
			return;
		}
		setEmptyError(false);
		if (swaps.length > 0) {
			setAskSwap(true);
			return;
		}
		onAction({ type: "ready" });
	};

	return (
		<div
			className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 md:bottom-4"
			data-team={you}
		>
			{notice && folded !== notice ? (
				<div className="bg-card mb-2 rounded-xl shadow-lg">
					<UrgentNotices
						now={now}
						onDismiss={() => setFolded(notice)}
						session={session}
						trade={trade}
					/>
				</div>
			) : null}
			<div
				className={cn(
					"bg-card flex gap-3 rounded-2xl border p-3 shadow-lg sm:flex-row sm:items-center sm:gap-4 sm:px-4",
					review ? "flex-col" : "items-center"
				)}
			>
				<div className="min-w-0 flex-1 space-y-0.5">
					<p aria-live="polite" className="text-sm font-medium" role="status">
						{statusLine(trade, you, partner, now)}
					</p>
					<p className="text-muted-foreground truncate text-xs max-sm:hidden">
						You give {describeSide(me)}. You get{" "}
						{describeSide(trade.sides[them])}.
					</p>
					{notice && folded === notice ? (
						<button
							className="text-brand-text text-xs underline underline-offset-2"
							onClick={() => setFolded(null)}
							type="button"
						>
							Show what changed
						</button>
					) : null}
					{showError ? (
						<FieldError id="ready-error">
							Put an item, credits or gems on the table first.
						</FieldError>
					) : null}
				</div>
				<div
					className={cn(
						"flex shrink-0 items-center gap-2",
						review && "max-sm:[&>*]:flex-1"
					)}
					ref={barRef}
				>
					{review ? (
						<>
							<Button
								className="h-11"
								onClick={() => onAction({ type: "unready" })}
								variant="outline"
							>
								Back to table
							</Button>
							<ConfirmButton
								confirmed={me.confirmed}
								onConfirm={() => onAction({ type: "confirm" })}
								wait={confirmOpensIn(trade, now)}
							/>
						</>
					) : null}
					{!review && me.ready ? (
						<Button
							className="h-11 min-w-32 sm:min-w-36"
							disabled={!can.unready}
							onClick={() => onAction({ type: "unready" })}
							variant="outline"
						>
							Not ready
						</Button>
					) : null}
					{review || me.ready ? null : (
						<Button
							aria-describedby={showError ? "ready-error" : undefined}
							className={cn(BIG, TEAM_BUTTON)}
							disabled={!can.edit}
							onClick={pressReady}
						>
							<CheckIcon data-icon="inline-start" strokeWidth={3} />
							Ready
						</Button>
					)}
				</div>
			</div>
			<ConfirmDialog
				confirmLabel="Ready anyway"
				description={`${partner} replaced an item with one that looks like it after you pressed Ready. Read the swap notice first. Press Ready only if you want the new item.`}
				destructive
				onConfirm={() => onAction({ type: "ready" })}
				onOpenChange={setAskSwap}
				open={askSwap}
				title="Ready with the swapped item?"
			/>
		</div>
	);
}
