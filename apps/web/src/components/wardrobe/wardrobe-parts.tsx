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
				"rounded-full px-2 py-0.5 font-bold text-[11px] uppercase tracking-wide",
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
					"flex items-baseline gap-1 font-display font-extrabold leading-none",
					large ? "text-4xl" : "text-2xl"
				)}
			>
				{item.hours} h
				<span className="font-medium font-sans text-muted-foreground text-sm">
					of play
				</span>
			</p>
			<p className="mt-1 inline-flex items-center gap-1 text-muted-foreground text-xs tabular-nums">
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
			<p className="inline-flex items-center gap-1 font-semibold text-success text-xs">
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
				className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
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
					p.ready ? "font-semibold text-success" : "text-muted-foreground"
				)}
			>
				{p.ready ? "Ready to unlock" : `${formatPlay(p.hoursLeft)} to go`}
			</p>
		</div>
	);
}
