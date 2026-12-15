import type { Route } from "next";
import Link from "next/link";

import { DailyCoin } from "./art/coin";
import { formatCountdown } from "./rules/week";
import type { CoinStatus } from "./status";

/** Where Daily Games will live once the Arcade routes are on main. */
export const DAILY_GAMES_HREF = "/arcade/daily";

function lineOf(status: CoinStatus): { action: string; text: string } {
	switch (status.kind) {
		case "claim":
			return { action: "Claim it", text: "Today's coin is ready." };
		case "pocket-full":
			return { action: "Play", text: "Your pocket is full. Play a coin." };
		case "play":
			return {
				action: "Play",
				text:
					status.coins === 1
						? "1 coin to play."
						: `${status.coins} coins to play.`,
			};
		case "all-played":
			return { action: "Daily Games", text: "All 3 games played today." };
		default:
			return {
				action: "Daily Games",
				text: `Next coin in ${formatCountdown(status.msLeft)}.`,
			};
	}
}

/**
 * The daily coin in one row, for the Daily tasks page and the home rail (it
 * sits next to `DailyCard`). The whole point is the link to Daily Games.
 */
export function DailyCoinCard({ status }: { status: CoinStatus }) {
	const line = lineOf(status);
	const gone = status.kind === "empty";
	return (
		<section className="flex items-center gap-3 rounded-2xl bg-muted/60 p-4">
			<span className="block size-12 shrink-0">
				{gone ? (
					<span className="block size-full rounded-full border-2 border-border border-dashed" />
				) : (
					<DailyCoin plain />
				)}
			</span>
			<div className="min-w-0 flex-1">
				<h2 className="font-display font-extrabold text-[22px] uppercase leading-none">
					Daily coin
				</h2>
				<p className="mt-1 text-muted-foreground text-sm">{line.text}</p>
			</div>
			<Link
				className="shrink-0 font-semibold text-brand-text text-xs hover:underline"
				href={DAILY_GAMES_HREF as Route}
			>
				{line.action}
			</Link>
		</section>
	);
}
