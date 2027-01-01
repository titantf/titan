"use client";

import { formatCountdown } from "@hype/contracts/daily-games/week";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

import { DailyCoin } from "./art/coin";
import { GAMES } from "./games";
import type { CoinStatus } from "./status";

interface PanelCopy {
	body: string;
	/** The coin is on the table (bright) or gone (an empty socket). */
	coin: boolean;
	title: string;
}

function copyOf(status: CoinStatus | null, maxCoins: number): PanelCopy {
	if (!status) {
		return {
			body: "Sign in each day and a daily coin is yours. One coin is one play of any game below.",
			coin: true,
			title: "A coin a day",
		};
	}
	switch (status.kind) {
		case "claim":
			return {
				body: "You signed in today, so it is yours. Claim it, then spend it on a game.",
				coin: true,
				title: "Today's coin is ready",
			};
		case "unfinished":
			return {
				body: `You started ${GAMES[status.game].name} and its coin is already spent. Press Continue below to play on.`,
				coin: true,
				title: "Finish your game",
			};
		case "pocket-full":
			return {
				body: `Your pocket holds ${maxCoins} coins and it is full. Play one game, then claim today's coin.`,
				coin: true,
				title: "Play a coin first",
			};
		case "play":
			return {
				body: "Pick a game below. One coin is one play, and each game can be played once a day.",
				coin: true,
				title:
					status.coins === 1
						? "1 coin to play"
						: `${status.coins} coins to play`,
			};
		case "all-played":
			return {
				body:
					status.coins > 0
						? "You played every game today. The coin you have left keeps for tomorrow."
						: "You played every game today. Come back tomorrow for a new coin.",
				coin: status.coins > 0,
				title: "All 3 games played",
			};
		default:
			return {
				body: `Come back in ${formatCountdown(status.msLeft)} for the next one. Your week keeps its stamps.`,
				coin: false,
				title: "No coin left today",
			};
	}
}

/** Three small slots: the coins in the pocket and the room that is left. */
function Pocket({ coins, maxCoins }: { coins: number; maxCoins: number }) {
	return (
		<div className="flex items-center gap-2 text-muted-foreground text-xs">
			<span aria-hidden="true" className="flex gap-1">
				{Array.from({ length: maxCoins }, (_, i) => (
					<span
						className={cn(
							"block size-5 rounded-full",
							i < coins ? "" : "ring-2 ring-border ring-inset"
						)}
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed slots, the position is the identity
						key={i}
					>
						{i < coins ? <DailyCoin plain /> : null}
					</span>
				))}
			</span>
			<span className="tabular-nums">
				Pocket: {coins} of {maxCoins} coins
			</span>
		</div>
	);
}

/**
 * The coin and what to do with it now: claim it, play it, or wait for the
 * next one. `status` null is a visitor who is not signed in.
 */
export function CoinPanel({
	status,
	coins,
	maxCoins,
	pending,
	onClaim,
}: {
	status: CoinStatus | null;
	coins: number;
	maxCoins: number;
	pending: boolean;
	onClaim: () => void;
}) {
	const copy = copyOf(status, maxCoins);
	return (
		<section
			aria-labelledby="coin-panel-title"
			className="flex items-center gap-4 rounded-2xl bg-card p-4 sm:gap-6 sm:p-5"
		>
			<div className="relative size-24 shrink-0 sm:size-36">
				{copy.coin ? (
					<DailyCoin />
				) : (
					<span
						aria-hidden="true"
						className="block size-full rounded-full border-[3px] border-border border-dashed bg-muted"
					/>
				)}
				{status?.kind === "play" && status.coins > 1 ? (
					<span
						aria-hidden="true"
						className="absolute -right-1 -bottom-1 flex h-8 min-w-8 items-center justify-center rounded-full bg-foreground px-2 font-display font-extrabold text-background text-sm tabular-nums"
					>
						×{status.coins}
					</span>
				) : null}
			</div>
			<div className="min-w-0 flex-1 space-y-2.5">
				<p className="font-semibold text-brand-text text-xs">Daily coin</p>
				<h2
					className="text-balance font-display font-extrabold text-[26px] uppercase leading-[0.95] sm:text-[32px]"
					id="coin-panel-title"
				>
					{copy.title}
				</h2>
				<p
					aria-live="polite"
					className="max-w-prose text-muted-foreground text-sm"
					role="status"
				>
					{copy.body}
				</p>
				{status === null ? (
					<SteamSignInButton size="lg" />
				) : (
					<>
						{status.kind === "claim" ? (
							<Button
								busy={pending}
								className="bg-brand text-brand-foreground hover:bg-brand/85 max-sm:h-11"
								onClick={onClaim}
								size="lg"
							>
								Claim today's coin
							</Button>
						) : null}
						<Pocket coins={coins} maxCoins={maxCoins} />
					</>
				)}
			</div>
		</section>
	);
}
