"use client";

// The picked items of a withdrawal: a line each with its count, the total,
// and the order button or the reason it is closed (#524).

import type { WithdrawItem } from "@hype/contracts/item-withdrawals";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { MinusIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { CurrencyText } from "@/components/core/currency-amount";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { Tf2ItemTile } from "@/components/items/tf2-item-tile";
import { qualityColor } from "@/components/tf2/outpost/qualities";
import { KindMark } from "@/components/tf2/outpost/trade-kind";
import { wholeAmount } from "@/lib/amount";
import { formatNumberFull } from "@/lib/format";

import { TradeUrlNeeded } from "../exchange/trade-url-needed";
import type { PickLine, WithdrawBlock } from "./model";

/** Gems to the last one: what a player is about to pay is never shortened. */
export function ExactGems({
	className,
	value,
}: {
	className?: string;
	value: number;
}) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1 whitespace-nowrap tabular-nums",
				className
			)}
		>
			<CurrencyIcon className="size-3.5" currency="gems" />
			{formatNumberFull(value)}
			<span className="sr-only"> gems</span>
		</span>
	);
}

/** The ways to change how many copies of an item are picked. */
export interface CountActions {
	onAdd: (item: WithdrawItem) => void;
	onCount: (item: WithdrawItem, count: number) => void;
	onRemove: (key: string) => void;
}

/** The count of a line, typed: thirty refined are not thirty taps. */
function CountField({
	line: { count, item },
	onCount,
}: {
	line: PickLine;
	onCount: CountActions["onCount"];
}) {
	// What is being typed; an empty field is not a count yet.
	const [draft, setDraft] = useState<string | null>(null);
	return (
		<Input
			aria-label={`How many ${item.name}`}
			className="h-7 w-11 px-1 text-center font-semibold tabular-nums"
			inputMode="numeric"
			onBlur={() => setDraft(null)}
			onChange={(event) => {
				const text = wholeAmount(event.target.value, 2);
				setDraft(text);
				if (Number(text) > 0) {
					onCount(item, Number(text));
				}
			}}
			value={draft ?? String(count)}
		/>
	);
}

function PickRow({
	actions: { onAdd, onCount, onRemove },
	line,
}: {
	actions: CountActions;
	line: PickLine;
}) {
	const { count, gems, item } = line;
	const short = count > item.available;
	return (
		<li
			className={cn(
				"flex items-center gap-2.5 rounded-xl p-1.5",
				short && "bg-warning/12"
			)}
		>
			<span className="w-12 shrink-0">
				<Tf2ItemTile
					badge={<KindMark kind="tf2" />}
					paint={item.spec.paint}
					src={item.iconUrl}
					tone={qualityColor(item.spec.quality)}
				/>
			</span>
			<div className="min-w-0 flex-1 space-y-1">
				<div className="flex items-baseline justify-between gap-2">
					<p className="truncate font-medium text-sm" title={item.name}>
						{item.name}
					</p>
					<ExactGems className="shrink-0 font-semibold text-sm" value={gems} />
				</div>
				<div className="flex items-center justify-between gap-2">
					{short ? (
						<p className="text-warning text-xs">
							Only {item.available} free now
						</p>
					) : (
						<p className="flex items-center gap-1 text-muted-foreground text-xs">
							<ExactGems value={item.gems} /> each
						</p>
					)}
					<div className="flex shrink-0 items-center gap-1">
						<Button
							aria-label={`One less ${item.name}`}
							onClick={() => onRemove(item.key)}
							size="icon-sm"
							variant="outline"
						>
							<MinusIcon />
						</Button>
						{item.available > 1 ? (
							<CountField line={line} onCount={onCount} />
						) : (
							<span className="w-6 text-center font-semibold text-sm tabular-nums">
								{count}
							</span>
						)}
						<Button
							aria-label={`One more ${item.name}`}
							disabled={count >= item.available}
							onClick={() => onAdd(item)}
							size="icon-sm"
							variant="outline"
						>
							<PlusIcon />
						</Button>
					</div>
				</div>
			</div>
		</li>
	);
}

export function PickList({
	actions,
	lines,
}: {
	actions: CountActions;
	lines: readonly PickLine[];
}) {
	if (lines.length === 0) {
		return (
			<p className="py-6 text-center text-muted-foreground text-sm">
				Nothing picked yet. Tap an item to add it.
			</p>
		);
	}
	return (
		<ul className="space-y-1">
			{lines.map((line) => (
				<PickRow actions={actions} key={line.item.key} line={line} />
			))}
		</ul>
	);
}

/** The total, and what it leaves of the gems the player can withdraw. */
export function PickSummary({ gems, total }: { gems: number; total: number }) {
	const left = gems - total;
	return (
		<dl className="space-y-1.5 text-sm">
			<div className="flex items-baseline justify-between gap-3">
				<dt className="font-semibold text-base">Total</dt>
				<dd>
					<ExactGems className="font-bold text-lg" value={total} />
				</dd>
			</div>
			<div className="flex items-baseline justify-between gap-3 text-muted-foreground">
				<dt>Left to withdraw</dt>
				<dd>
					{left < 0 ? (
						<span className="font-medium text-destructive tabular-nums">
							{formatNumberFull(-left)} short
						</span>
					) : (
						<ExactGems value={left} />
					)}
				</dd>
			</div>
		</dl>
	);
}

/** Why ordering is closed and what lifts it: never a dead button. */
export function BlockNotice({
	block: { detail, fix, title },
	className,
	onTrim,
}: {
	block: WithdrawBlock;
	className?: string;
	/** Drops the picks that are no longer free. */
	onTrim: () => void;
}) {
	return (
		<div
			className={cn("space-y-2 rounded-xl bg-tint-strong p-3", className)}
			data-withdraw-block=""
			role="note"
		>
			<p className="font-semibold text-sm">{title}</p>
			<p className="text-muted-foreground text-sm">
				<CurrencyText>{detail}</CurrencyText>
			</p>
			{fix === "trim" ? (
				<Button onClick={onTrim} size="sm">
					Remove them
				</Button>
			) : null}
			{fix === "tradeUrl" ? <TradeUrlNeeded /> : null}
		</div>
	);
}
