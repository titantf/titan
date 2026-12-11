"use client";

import type { WardrobeItemDto } from "@hype/contracts/wardrobe";
import type { WardrobeKind } from "@hype/contracts/wardrobe-catalog";
import { formatPlay, KIND_LABEL } from "@hype/contracts/wardrobe-catalog";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { formatCredits } from "@/lib/format";

import { progressOf } from "./state";

// The small pieces a Wardrobe tile, the goal card and the preview dialog share.

export function KindChip({ kind }: { kind: WardrobeKind }) {
	return (
		<span
			className={cn(
				"rounded-full px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase",
				kind === "unusual"
					? "wardrobe-unusual-chip text-black"
					: "bg-black/45 text-white backdrop-blur-sm"
			)}
		>
			{KIND_LABEL[kind]}
		</span>
	);
}

/** Hours first, credits under them: players think in evenings, not credits. */
export function Price({
	item,
	large = false,
}: {
	item: WardrobeItemDto;
	large?: boolean;
}) {
	return (
		<div>
			<p
				className={cn(
					"font-display flex items-baseline gap-1 leading-none font-extrabold",
					large ? "text-4xl" : "text-2xl"
				)}
			>
				{item.hours} h
				<span className="text-muted-foreground font-sans text-sm font-medium">
					of play
				</span>
			</p>
			<p className="text-muted-foreground mt-1 inline-flex items-center gap-1 text-xs tabular-nums">
				<CreditsIcon aria-hidden="true" className="size-3.5" />
				{formatCredits(item.priceCents, { unit: true })}
			</p>
		</div>
	);
}

export function Progress({
	item,
	balance,
	owned,
	rate,
}: {
	item: WardrobeItemDto;
	balance: number | null;
	owned: boolean;
	rate: number;
}) {
	if (owned) {
		return (
			<p className="text-success inline-flex items-center gap-1 text-xs font-semibold">
				<CheckIcon aria-hidden="true" className="size-3.5" />
				Owned
			</p>
		);
	}
	if (balance === null) {
		return null;
	}
	const p = progressOf(item, balance, rate);
	return (
		<div className="space-y-1.5">
			<div
				aria-hidden="true"
				// A track that shows on cards and dialogs alike, light and dark.
				className="bg-foreground/10 h-1.5 overflow-hidden rounded-full"
			>
				<div
					className={cn(
						"h-full rounded-full transition-[width] duration-700",
						p.ready ? "bg-success" : "bg-brand"
					)}
					style={{ width: `${p.percent}%` }}
				/>
			</div>
			<p
				className={cn(
					"text-xs",
					p.ready ? "text-success font-semibold" : "text-muted-foreground"
				)}
			>
				{p.ready ? "Ready to unlock" : `${formatPlay(p.hoursLeft)} to go`}
			</p>
		</div>
	);
}
