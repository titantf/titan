import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Coin3D, type Coin3DCurrency } from "@/components/core/coin/coin-3d";
import { OpenSection } from "@/components/core/open-section";
import { TAP_TALL } from "@/lib/tap-area";
import { fittedSize } from "./fit-title";
import { DISPLAY, KICKER } from "./parts";

/**
 * The three currencies, big: the 3D credits coin, lucky coin and gem
 * (components/core/coin) spinning over a glow in their own colour, each with
 * how it is earned and where it is spent. The rates are the docs' own
 * (getting-started, economy, casino/lottery).
 */

const COINS: readonly {
	currency: Coin3DCurrency;
	earn: string;
	glow: string;
	href: Route;
	name: string;
	spend: string;
	spendLabel: string;
}[] = [
	{
		currency: "credits",
		earn: "Every level-up pays credits, and so do daily contracts and campaign rewards.",
		glow: "rgb(240 178 52 / 0.42)",
		href: "/shop",
		name: "Credits",
		spend: "Spend them in the item store, or type !buy in game.",
		spendLabel: "Open the store",
	},
	{
		currency: "gems",
		earn: "A gem drops for every 3 minutes you play on any server, and twice as many on servers running the daily raid's gamemode.",
		glow: "rgb(64 214 236 / 0.4)",
		href: "/bank",
		name: "Gems",
		spend: "They buy everything from Titan credits to TF2 items.",
		spendLabel: "See what gems buy",
	},
	{
		currency: "luckycoins",
		earn: "A lucky coin drops for every minute you play, two on Mondays, and every round you win adds one more.",
		glow: "rgb(92 196 104 / 0.4)",
		href: "/arcade/lottery",
		name: "Lucky coins",
		spend: "One buys a lottery ticket, and they open Break the Safe.",
		spendLabel: "Play the lottery",
	},
];

export function Wallet() {
	return (
		<div className="mt-10">
			<h3
				className={cn(
					DISPLAY,
					"max-w-5xl text-[clamp(2rem,6.4cqw,4rem)] leading-[0.9]"
				)}
			>
				Earn credits, gems and lucky coins. Just by playing.
			</h3>
			<ul className="mt-6 grid @3xl:grid-cols-3 @3xl:gap-4 gap-3">
				{/* Side by side, a taller card gives its room to the text row only. */}
				{COINS.map((coin) => (
					<li
						className="tl-settle relative isolate grid @3xl:grid-cols-1 @xl:grid-cols-[10rem_minmax(0,1fr)] grid-cols-[7rem_minmax(0,1fr)] @3xl:grid-rows-[auto_auto_auto_1fr_auto] @3xl:justify-items-center gap-x-4 gap-y-1 overflow-hidden rounded-[22px] bg-[var(--tl-ink)] @3xl:px-6 px-4 @3xl:pt-8 pt-4 @3xl:pb-6 pb-5 @3xl:text-center text-[var(--tl-cream)]"
						data-currency={coin.currency}
						key={coin.currency}
					>
						<span
							aria-hidden="true"
							className="absolute @3xl:top-4 top-1/2 @3xl:left-1/2 left-2 -z-10 @3xl:size-[17rem] @xl:size-48 size-36 @3xl:-translate-x-1/2 -translate-y-1/2 @3xl:translate-y-0 rounded-full blur-2xl"
							style={{
								background: `radial-gradient(closest-side, ${coin.glow}, transparent)`,
							}}
						/>
						{/* One live coin at 200px, scaled to 160px or 112px in narrower columns. */}
						<div className="@3xl:row-span-1 @xl:row-span-4 row-span-2 @3xl:size-[200px] @xl:size-40 size-28 self-center">
							<Coin3D
								className="origin-top-left @3xl:scale-100 @xl:scale-[0.8] scale-[0.56]"
								currency={coin.currency}
								label={coin.name}
								size={200}
							/>
						</div>
						<p className={cn(KICKER, "@3xl:mt-5 self-end text-xs opacity-70")}>
							Earn
						</p>
						<div className="@container w-full self-start text-[clamp(1.9rem,3cqw,2.5rem)]">
							<p
								className={cn(DISPLAY, "wrap-normal leading-none")}
								style={{ fontSize: fittedSize(coin.name) }}
							>
								{coin.name}
							</p>
						</div>
						<div className="@3xl:col-span-1 @xl:col-span-1 col-span-2 @3xl:mt-3 @xl:mt-2 mt-3 space-y-2 font-medium text-[15px] leading-snug">
							<p>{coin.earn}</p>
							<p className="opacity-75">{coin.spend}</p>
						</div>
						<OpenSection href={coin.href}>
							<Link
								className={cn(
									"group @3xl:col-span-1 @xl:col-span-1 col-span-2 mt-4 inline-flex items-center gap-2 justify-self-start @3xl:justify-self-center font-bold text-[15px] text-[var(--tl-ylw)] underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[var(--tl-ylw)]",
									TAP_TALL
								)}
								href={coin.href}
							>
								{coin.spendLabel}
								<ArrowRightIcon
									aria-hidden="true"
									className="size-4 transition-transform group-hover:translate-x-0.5"
								/>
							</Link>
						</OpenSection>
					</li>
				))}
			</ul>
		</div>
	);
}
