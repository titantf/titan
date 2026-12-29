import {
	COLOURED_GEMS,
	colouredGemSources,
	GEM_COLOURS,
	type GemColour,
} from "@hype/contracts/coloured-gem-rules";
import type { ColouredGemSummary } from "@hype/contracts/coloured-gems";
import { Progress } from "@hype/ui/components/progress";
import type { Route } from "next";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { Num } from "@/components/core/num";
import { SIDE_TITLE } from "@/components/site/section-title";
import { TAP_TALL } from "@/lib/tap-area";

import { gemsOf } from "./gem-math";

function GemBalance({
	colour,
	summary,
}: {
	colour: GemColour;
	summary: ColouredGemSummary;
}) {
	const { currency, dailyLimit, name, purpose } = COLOURED_GEMS[colour];
	const { balance, earnedToday } = gemsOf(summary, colour);
	return (
		<li className="flex flex-col gap-4 rounded-xl bg-card p-5">
			<div className="flex items-center gap-3">
				<CurrencyIcon className="size-10 scale-100" currency={currency} />
				<div className="min-w-0">
					<h2 className={SIDE_TITLE}>{name}</h2>
					<p className="font-display font-extrabold text-3xl tabular-nums leading-tight">
						<Num value={balance} />
					</p>
				</div>
			</div>
			<div className="space-y-1.5">
				<Progress
					aria-label={`${name} earned today`}
					className="[&_[data-slot=progress-track]]:h-2"
					value={Math.min(100, (earnedToday / dailyLimit) * 100)}
				/>
				<p className="text-muted-foreground text-sm tabular-nums">
					{earnedToday} of {dailyLimit} earned today
				</p>
			</div>
			<div className="space-y-2 text-sm">
				<p className="font-medium">{purpose}</p>
				<ul className="space-y-1.5 text-muted-foreground">
					{colouredGemSources(colour).map((row) => (
						<li className="flex justify-between gap-3" key={row.source}>
							<span>{row.text}</span>
							<CurrencyAmount
								amount={row.amount}
								className="shrink-0 text-foreground"
								currency={currency}
								sign="+"
							/>
						</li>
					))}
				</ul>
			</div>
			<Link
				className={`${TAP_TALL} mt-auto text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground`}
				href={`/bank/history?currency=${currency}` as Route}
			>
				History<span className="sr-only">{` of your ${colour} gems`}</span>
			</Link>
		</li>
	);
}

/** Each colour: how many, what today still pays and everything that earns it. */
export function GemBalances({ summary }: { summary: ColouredGemSummary }) {
	return (
		<section aria-label="Your coloured gems" className="space-y-3">
			<ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
				{GEM_COLOURS.map((colour) => (
					<GemBalance colour={colour} key={colour} summary={summary} />
				))}
			</ul>
			<p className="text-muted-foreground text-sm">
				The daily limits start again at midnight UTC. You earn on official Titan
				servers and on this website.
			</p>
		</section>
	);
}
