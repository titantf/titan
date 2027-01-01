import { formatCountdown } from "@hype/contracts/daily-games/week";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { DailyCoin } from "./art/coin";
import { GAMES } from "./games";
import type { CoinStatus } from "./status";

/** Where Daily Games lives. */
export const DAILY_GAMES_HREF = "/arcade/daily";

function lineOf(status: CoinStatus): { action: string; text: string } {
	switch (status.kind) {
		case "claim":
			return { action: "Claim it", text: "Today's coin is ready." };
		case "unfinished":
			return {
				action: "Continue",
				text: `${GAMES[status.game].name} is not finished yet.`,
			};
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
 * The daily coin in one row, for the Daily tasks page. The whole point is the
 * link to Daily Games.
 */
export function DailyCoinCard({ status }: { status: CoinStatus }) {
	const line = lineOf(status);
	const gone = status.kind === "empty";
	// Something to do now stands out; a look at the page does not.
	const waits = ["claim", "play", "pocket-full", "unfinished"].includes(
		status.kind
	);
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
				className={cn(
					buttonVariants({
						size: "sm",
						variant: waits ? "default" : "outline",
					}),
					"pointer-coarse:h-11"
				)}
				href={DAILY_GAMES_HREF as Route}
			>
				{line.action}
			</Link>
		</section>
	);
}
