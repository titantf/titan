"use client";

import type {
	HuntClaimResult,
	HuntItem,
	HuntMine,
	HuntView,
} from "@hype/contracts/hunt";
import { HUNT_KEEP_MINUTES } from "@hype/contracts/hunt-limits";
import { Button } from "@hype/ui/components/button";
import { AwardIcon, TrophyIcon } from "lucide-react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { ViewerDate } from "@/components/core/viewer-date";
import { QualityTag } from "@/components/items/item-image";
import { ItemPicture } from "@/components/items/item-picture";
import { PlayerPicture } from "@/components/player/player-picture";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { PlayerCell } from "@/components/stats/player-cell";
import { CountStepper } from "@/components/steps/stepper";

import { endWords, heldLine, leavesTogether } from "./hunt-words";

type Prize = Pick<HuntView, "gems" | "prize" | "title">;

/** The Iconic item, the gems and the title. */
export function HuntPrize({ prize: { gems, prize, title } }: { prize: Prize }) {
	return (
		<section
			aria-labelledby="hunt-prize"
			className="flex h-full items-center overflow-hidden rounded-2xl bg-card"
		>
			{prize ? (
				<div className="hunt-prize-art">
					<ItemPicture
						alt=""
						className="size-24 object-contain"
						item={prize}
						size={96}
					/>
				</div>
			) : null}
			<div className="min-w-0 flex-1 space-y-3 p-4">
				<div className="space-y-1">
					<h2 className="text-muted-foreground text-sm" id="hunt-prize">
						The prize
					</h2>
					{prize ? (
						<>
							<p className="text-balance break-words font-display font-extrabold text-xl leading-tight">
								{prize.name}
							</p>
							<QualityTag quality={prize.quality} />
						</>
					) : null}
				</div>
				<ul className="space-y-1.5 font-semibold text-sm">
					<li>
						<CurrencyAmount
							amount={gems}
							className="gap-2 before:-me-2"
							currency="gems"
							iconClassName="size-5 scale-100"
						/>
					</li>
					<li className="flex items-center gap-2">
						<AwardIcon
							aria-hidden="true"
							className="size-5 shrink-0 text-muted-foreground"
						/>
						The title {title}
					</li>
				</ul>
			</div>
		</section>
	);
}

/** The prize of the hunt after this one, small. */
export function NextPrize({ prize }: { prize: HuntItem }) {
	return (
		<div className="flex items-center gap-4">
			<ItemPicture
				alt=""
				className="size-16 shrink-0 object-contain"
				item={prize}
				size={64}
			/>
			<p className="min-w-0">
				<span className="block text-sm text-white/85">The prize</span>
				<span className="block break-words font-display font-extrabold text-xl leading-tight">
					{prize.name}
				</span>
			</p>
		</div>
	);
}

/** Until when this player has to play to keep which card. */
export function HuntLeaves({
	hunt,
	leaves,
}: {
	hunt: HuntView;
	leaves: HuntMine["leaves"];
}) {
	return leaves.length === 0 ? null : (
		<div className="space-y-2 border-t px-3 pt-4 pb-2 text-sm">
			<p className="font-semibold">Play to keep your cards</p>
			<p className="text-pretty text-muted-foreground text-xs">
				{HUNT_KEEP_MINUTES} minutes on our servers before this time, or the card
				goes back into play.
			</p>
			<ul className="space-y-1.5">
				{leavesTogether(hunt, leaves).map(({ at, cards }) => (
					<li key={at}>
						<span className="block break-words">{cards}</span>
						<ViewerDate
							at={at}
							className="block text-muted-foreground text-xs"
							format="time"
						/>
					</li>
				))}
			</ul>
		</div>
	);
}

/** The way to win, in place of the clues, for the player who has all nine. */
export function HuntClaim({
	busy,
	onClaim,
}: {
	busy: boolean;
	onClaim: () => void;
}) {
	return (
		<section
			aria-labelledby="hunt-claim"
			className="hunt-panel h-full space-y-5 p-5 sm:p-6"
			data-tone="red"
		>
			<h2
				className="text-balance font-display font-extrabold text-2xl uppercase leading-none sm:text-3xl"
				id="hunt-claim"
			>
				You have all nine cards
			</h2>
			<p className="text-pretty text-white/90">
				Claim the win and the hunt is yours. You keep the cards.
			</p>
			<Button
				busy={busy}
				className="h-12 w-full bg-white px-8 text-[#611619] text-base hover:bg-white/90 sm:w-auto"
				onClick={onClaim}
				size="lg"
			>
				<TrophyIcon aria-hidden="true" /> Claim the win
			</Button>
		</section>
	);
}

/** How many cards this player has. */
export function HuntHand({
	failed,
	held,
	loading,
	onRetry,
	signedIn,
	total,
}: {
	/** The cards of this player did not load. */
	failed: boolean;
	held: number;
	loading: boolean;
	onRetry: () => void;
	signedIn: boolean;
	total: number;
}) {
	if (!signedIn) {
		return (
			<div className="space-y-3">
				<p className="text-pretty text-muted-foreground text-sm">
					Sign in to see which cards you have.
				</p>
				<SteamSignInButton className="h-11 w-full" size="lg" />
			</div>
		);
	}
	if (loading) {
		return (
			<p className="text-muted-foreground text-sm" role="status">
				Looking for your cards…
			</p>
		);
	}
	if (failed) {
		return (
			<div className="space-y-3">
				<p className="text-muted-foreground text-sm">
					Couldn't look up your cards.
				</p>
				<Button className="h-10 px-4" onClick={onRetry} variant="secondary">
					Try again
				</Button>
			</div>
		);
	}
	const line = heldLine(held, total);
	return (
		<div className="space-y-3">
			<p className="font-semibold text-sm">{line}</p>
			<CountStepper label={line} max={total} value={held} />
		</div>
	);
}

/** The hunt that is over: who won, how, and when. `claimed` is this player's own win just now. */
export function HuntWon({
	claimed,
	hunt,
	mine,
}: {
	claimed: HuntClaimResult | undefined;
	hunt: HuntView;
	mine: boolean;
}) {
	const { endedAt, winner, winnerCards } = hunt;
	const { text, title } = endWords(hunt, mine);
	return (
		<section
			aria-labelledby="hunt-won"
			className="hunt-panel space-y-3 p-6 sm:p-8"
			data-tone="red"
		>
			{claimed && !claimed.repeated ? (
				<ConfettiBurst count={40} spread={220} />
			) : null}
			{winner || mine || winnerCards !== null ? (
				<TrophyIcon aria-hidden="true" className="size-10 text-[#ffd98a]" />
			) : null}
			<h2
				className="text-balance break-words font-display font-extrabold text-4xl uppercase leading-none sm:text-5xl"
				id="hunt-won"
			>
				{title}
			</h2>
			<p className="text-pretty text-white/90">{text}</p>
			{winner ? (
				// On a card of its own: a name can have any colour.
				<div className="max-w-sm rounded-xl bg-card p-3 text-foreground">
					<PlayerCell
						picture={<PlayerPicture className="size-12" player={winner} />}
						player={winner}
					/>
				</div>
			) : null}
			<p className="text-sm text-white/85">
				<ViewerDate at={endedAt} format="time" />
			</p>
		</section>
	);
}
