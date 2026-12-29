"use client";

import type { WardrobeItemDto } from "@hype/contracts/wardrobe";
import {
	KIND_LABEL,
	type WardrobeKind,
} from "@hype/contracts/wardrobe-catalog";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { CountStepper } from "@/components/steps/stepper";

import { progressOf } from "./state";

// The small pieces of a look on its own (look-view.tsx).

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

/** What it costs, in credits. */
export function Price({ item }: { item: Pick<WardrobeItemDto, "priceCents"> }) {
	return (
		<p className="font-display font-extrabold text-2xl leading-none">
			<CurrencyAmount amount={item.priceCents} currency="credits" />
		</p>
	);
}

export function Progress({
	item,
	balance,
	owned,
}: {
	item: WardrobeItemDto;
	balance: number | null;
	owned: boolean;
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
	const p = progressOf(item, balance);
	return (
		<div className="space-y-1.5">
			<CountStepper max={item.priceCents} thin value={balance} />
			<p
				className={cn(
					"text-xs",
					p.ready ? "font-semibold text-success" : "text-muted-foreground"
				)}
			>
				{p.ready ? (
					"Ready to unlock"
				) : (
					<>
						<CurrencyAmount amount={p.missingCents} currency="credits" />{" "}
						missing
					</>
				)}
			</p>
		</div>
	);
}
