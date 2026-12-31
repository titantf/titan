"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type CSSProperties, type ReactNode, useState } from "react";
import {
	SpinningCreditsIcon,
	SpinningGemsIcon,
	SpinningLuckyCoinsIcon,
	SpinningTicketsIcon,
} from "@/components/core/currency-icon";
import { useCloseOnNewPage } from "@/hooks/use-close-on-new-page";
import {
	formatCredits,
	formatCreditsFull,
	formatNumber,
	formatNumberFull,
} from "@/lib/format";
import type { Balances as BalancesType } from "@/lib/types";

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
	{
		format: formatNumber,
		full: formatNumberFull,
		icon: SpinningTicketsIcon,
		key: "tickets",
		label: "Reward tickets",
	},
];

// The wallet's cards load when the chip is first opened, never with the page.
const CurrencyWallet = dynamic(
	() =>
		import("@/components/commerce/wallet/currency-wallet").then(
			(m) => m.CurrencyWallet
		),
	{ loading: () => <div aria-hidden="true" className="aspect-[100/92]" /> }
);

/**
 * The balance chip (open rail, phone drawer, admin top bar): credits, gems,
 * lucky coins and reward tickets in short figures. Pressing it opens the leather wallet
 * (#968) in a popover, or a bottom sheet on phones, with each currency as a
 * pull-out card. Its name
 * and title carry every exact figure ("Credits: $976,402.10, …"), so
 * keyboard, touch and screen-reader users get what the figures stand for.
 * The account menu and the phone account sheet show `BalanceTiles` instead.
 */
export function Balances({
	align = "end",
	balances,
	className,
	onNavigate,
	side = "bottom",
}: {
	align?: "center" | "end" | "start";
	balances: BalancesType;
	/** Replaces the default visibility ("hidden sm:flex") and width. */
	className?: string;
	/** Called when a link in the wallet is followed (the drawer closes). */
	onNavigate?: () => void;
	side?: "bottom" | "right" | "top";
}) {
	const [open, setOpen] = useState(false);
	useCloseOnNewPage(() => setOpen(false));
	const phone = useIsMobile();
	const full = ITEMS.map(
		(item) => `${item.label}: ${item.full(balances[item.key])}`
	).join(", ");
	const chip = {
		className: cn(
			"h-8 items-center rounded-full bg-muted px-1 font-mono font-semibold text-xs tabular-nums outline-none hover:bg-foreground/[0.07] focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-foreground/[0.07]",
			className ?? "hidden sm:flex"
		),
		"data-testid": "balances",
		title: full,
	};
	const amounts = ITEMS.map((item) => (
		<span
			aria-hidden="true"
			className="flex min-w-0 items-center justify-center gap-1.5 px-1.5"
			key={item.key}
		>
			<item.icon aria-hidden="true" className="size-3.5 shrink-0" />
			<span className="truncate">{item.format(balances[item.key])}</span>
		</span>
	));
	const figures = (
		<>
			<span className="sr-only">{`Open wallet. ${full}`}</span>
			{amounts}
		</>
	);
	const wallet = open ? (
		<CurrencyWallet
			onNavigate={() => {
				setOpen(false);
				onNavigate?.();
			}}
		/>
	) : null;
	// Phones get the wallet in a bottom sheet of at most half the screen; it
	// scrolls inside when a card is open (#999).
	if (phone) {
		return (
			<>
				<button
					{...chip}
					aria-expanded={open}
					aria-haspopup="dialog"
					onClick={() => setOpen(true)}
					type="button"
				>
					{figures}
				</button>
				<BottomSheet onOpenChange={setOpen} open={open} title="Wallet">
					<SheetBody className="px-3 pt-1 pb-4">{wallet}</SheetBody>
				</BottomSheet>
			</>
		);
	}
	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger {...chip}>{figures}</PopoverTrigger>
			<PopoverContent
				align={align}
				aria-label="Wallet"
				className="max-h-(--available-height) w-[min(26rem,calc(100vw-1.5rem))] overflow-y-auto p-3"
				collisionPadding={12}
				side={side}
				sideOffset={8}
			>
				{wallet}
			</PopoverContent>
		</Popover>
	);
}

/**
 * The wallet as two rows of equal tiles for the head of the account menu and the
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
			className={cn("grid grid-cols-2 gap-1", className)}
			data-testid="balance-tiles"
		>
			{ITEMS.map((item) => {
				const full = `${item.label}: ${item.full(balances[item.key])}`;
				const amount = item.format(balances[item.key]);
				return (
					// A tile is a size container (#1111): in the 18rem account menu
					// the art sits above the name, so "Lucky coins" shows whole, and
					// a long amount ("$9,999.99", nine characters) steps down from
					// 14 px just enough to fit the tile's width.
					<li
						className="@container flex min-w-0 flex-col gap-1 rounded-lg bg-background/70 px-2 py-1.5 dark:bg-background/45"
						key={item.key}
						title={full}
					>
						<span
							aria-hidden="true"
							className="flex min-w-0 @[5.5rem]:flex-row flex-col items-start @[5.5rem]:items-center @[5.5rem]:gap-1.5 gap-1 text-[11px] text-muted-foreground leading-4"
						>
							<item.icon aria-hidden="true" className="size-4 shrink-0" />
							<span className="max-w-full truncate">{item.label}</span>
						</span>
						<span className="sr-only">{full}</span>
						<span
							aria-hidden="true"
							className="whitespace-nowrap font-mono font-semibold text-[length:min(0.875rem,calc(100cqi/(var(--chars)*0.58)))] text-foreground tabular-nums leading-5"
							style={{ "--chars": amount.length } as CSSProperties}
						>
							{amount}
						</span>
					</li>
				);
			})}
		</ul>
	);
}
