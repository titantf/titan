"use client";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import {
	GemsIcon,
	LuckyCoinsIcon,
	SpinningCreditsIcon,
} from "@/components/core/currency-icon";
import { formatCompact, formatCredits, formatNumber } from "@/lib/format";
import type { Balances as BalancesType } from "@/lib/types";

/** "$412.50", "$4,032", then "$124.5K": short enough for a third of the menu. */
function creditsTile(cents: number): string {
	if (cents < 100_000) {
		return formatCredits(cents);
	}
	if (cents < 10_000_000) {
		return `$${formatNumber(Math.round(cents / 100))}`;
	}
	return `$${formatCompact(cents / 100)}`;
}

const ITEMS: {
	key: keyof BalancesType;
	label: string;
	icon: (props: {
		className?: string;
		"aria-hidden"?: boolean | "true" | "false";
	}) => ReactNode;
	format: (n: number) => string;
	full: (n: number) => string;
	/** The account menu's tiles are narrow: short figures, the full one in the title. */
	tile: (n: number) => string;
}[] = [
	{
		format: formatCredits,
		full: formatCredits,
		tile: creditsTile,
		icon: SpinningCreditsIcon,
		key: "credits",
		label: "Credits",
	},
	{
		format: formatCompact,
		full: formatNumber,
		icon: GemsIcon,
		tile: formatCompact,
		key: "gems",
		label: "Gems",
	},
	{
		format: formatCompact,
		full: formatNumber,
		icon: LuckyCoinsIcon,
		tile: formatCompact,
		key: "luckycoins",
		label: "Lucky coins",
	},
];

/**
 * Top-bar wallet (sm and up). Each amount is a focusable button whose name
 * carries the label ("Gems: 27,332"), so keyboard, touch and screen-reader
 * users get what the tooltip shows on hover. The account menu and the phone
 * account sheet show `BalanceTiles` instead.
 */
export function Balances({
	balances,
	className,
}: {
	balances: BalancesType;
	/** Replaces the default visibility ("hidden sm:flex") and width. */
	className?: string;
}) {
	return (
		<div
			className={cn(
				"bg-muted items-center rounded-full",
				className ?? "hidden sm:flex"
			)}
			data-testid="balances"
		>
			{ITEMS.map((item) => (
				<Tooltip key={item.key}>
					<TooltipTrigger
						render={
							<button
								className="hover:bg-foreground/[0.07] focus-visible:ring-ring flex h-8 min-w-0 items-center justify-center gap-1.5 px-2.5 font-mono text-xs font-semibold tabular-nums outline-none first:rounded-l-full last:rounded-r-full focus-visible:ring-2"
								type="button"
							/>
						}
					>
						<item.icon aria-hidden="true" className="size-3.5 shrink-0" />
						<span className="sr-only">
							{item.label}: {item.full(balances[item.key])}
						</span>
						<span aria-hidden="true" className="truncate">
							{item.format(balances[item.key])}
						</span>
					</TooltipTrigger>
					<TooltipContent>
						{item.label}: {item.full(balances[item.key])}
					</TooltipContent>
				</Tooltip>
			))}
		</div>
	);
}

/**
 * The wallet as three tiles (art, amount, name) for the head of the account
 * menu and the account sheet. Plain text: the amounts are read with their
 * names, and the full figure sits in the tile's title.
 */
export function BalanceTiles({
	balances,
	className,
}: {
	balances: BalancesType;
	className?: string;
}) {
	return (
		<div
			className={cn("grid grid-cols-3 gap-1", className)}
			data-testid="balance-tiles"
		>
			{ITEMS.map((item) => (
				<div
					className="bg-background/70 dark:bg-background/45 flex min-w-0 flex-col gap-0.5 rounded-lg px-2 py-1.5"
					key={item.key}
					title={`${item.label}: ${item.full(balances[item.key])}`}
				>
					<span className="flex min-w-0 items-center gap-1.5">
						<item.icon aria-hidden="true" className="size-4 shrink-0" />
						<span className="text-foreground truncate font-mono text-sm font-semibold tabular-nums">
							{item.tile(balances[item.key])}
						</span>
					</span>
					<span className="text-muted-foreground truncate text-[11px] leading-4">
						{item.label}
					</span>
				</div>
			))}
		</div>
	);
}
