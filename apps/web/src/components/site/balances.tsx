"use client";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import type { ReactNode } from "react";
import {
	SpinningCreditsIcon,
	SpinningGemsIcon,
	SpinningLuckyCoinsIcon,
} from "@/components/core/currency-icon";
import {
	formatCredits,
	formatCreditsFull,
	formatNumber,
	formatNumberFull,
} from "@/lib/format";
import type { Balances as BalancesType } from "@/lib/types";
import { IntentLink } from "./intent-link";

/**
 * Every balance follows the site-wide rule (`@hype/contracts/number-format`):
 * exact below 10,000 ("9,999", "$4,031.70"), short from there ("130.3K",
 * "$976.4K", "4.2M"), so the chip and the tiles never grow past nine
 * characters. The exact figure is in the tooltip/title and the screen-reader
 * label.
 */
const ITEMS: {
	key: keyof BalancesType;
	label: string;
	icon: (props: {
		className?: string;
		"aria-hidden"?: boolean | "true" | "false";
	}) => ReactNode;
	format: (n: number) => string;
	full: (n: number) => string;
}[] = [
	{
		format: formatCredits,
		full: formatCreditsFull,
		icon: SpinningCreditsIcon,
		key: "credits",
		label: "Credits",
	},
	{
		format: formatNumber,
		full: formatNumberFull,
		icon: SpinningGemsIcon,
		key: "gems",
		label: "Gems",
	},
	{
		format: formatNumber,
		full: formatNumberFull,
		icon: SpinningLuckyCoinsIcon,
		key: "luckycoins",
		label: "Lucky coins",
	},
];

/**
 * Top-bar wallet (sm and up). Each amount links to that currency's ledger
 * (/gems/history?currency=…); its name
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
				"items-center rounded-full bg-muted",
				className ?? "hidden sm:flex"
			)}
			data-testid="balances"
		>
			{ITEMS.map((item) => (
				<Tooltip key={item.key}>
					<TooltipTrigger
						render={
							<IntentLink
								className="flex h-8 min-w-0 items-center justify-center gap-1.5 px-2.5 font-mono font-semibold text-xs tabular-nums outline-none first:rounded-l-full last:rounded-r-full hover:bg-foreground/[0.07] focus-visible:ring-2 focus-visible:ring-ring"
								href={`/gems/history?currency=${item.key}` as Route}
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
 * The wallet as three equal tiles for the head of the account menu and the
 * account sheet: art and name on top, the amount below at the tile's full
 * width, so a compact figure always fits whole. Screen readers get the name
 * with the exact figure; the tile's title shows it on hover.
 */
export function BalanceTiles({
	balances,
	className,
}: {
	balances: BalancesType;
	className?: string;
}) {
	return (
		<ul
			aria-label="Balances"
			className={cn("grid grid-cols-3 gap-1", className)}
			data-testid="balance-tiles"
		>
			{ITEMS.map((item) => {
				const full = `${item.label}: ${item.full(balances[item.key])}`;
				return (
					<li
						className="flex min-w-0 flex-col gap-1 rounded-lg bg-background/70 px-2 py-1.5 dark:bg-background/45"
						key={item.key}
						title={full}
					>
						<span
							aria-hidden="true"
							className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground leading-4"
						>
							<item.icon aria-hidden="true" className="size-4 shrink-0" />
							<span className="truncate">{item.label}</span>
						</span>
						<span className="sr-only">{full}</span>
						<span
							aria-hidden="true"
							className="whitespace-nowrap font-mono font-semibold text-foreground text-sm tabular-nums leading-5"
						>
							{item.format(balances[item.key])}
						</span>
					</li>
				);
			})}
		</ul>
	);
}
