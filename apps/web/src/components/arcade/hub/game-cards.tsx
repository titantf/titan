import type { ArcadeOverviewGame } from "@hype/contracts/arcade-overview";
import type { FeatureFlags } from "@hype/contracts/flag-registry";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { CurrencyText } from "@/components/core/currency-amount";
import { CardArt } from "@/components/site/card-art";
import { SectionCount, TodoMark } from "@/components/site/section-count";
import { NewHere } from "@/components/site/section-visit";

import { HubStatus } from "./hub-status";
import { WhileOpen } from "./while-open";

/** What a game's card can wait for (#1869), by the page it opens. */
const CARD_TODO = [
	"farm-check-in",
	"farm-harvest",
	"farm-water",
	"fortune-check-in",
	"sleigh-route",
] as const;

/** A game on the arcade page: what it is, and how it stands now (#2044). */
function GameCard({
	art,
	description,
	game,
	href,
	title,
}: {
	/** A file in public/art (see CardArt). */
	art: string;
	description: string;
	/** Whose live status the card shows. */
	game: ArcadeOverviewGame;
	href: Route;
	title: string;
}) {
	return (
		<Link className="group" href={href}>
			<Card className="h-full transition-colors group-hover:bg-tint-strong">
				<CardHeader className="gap-x-3">
					<CardTitle className="font-display font-extrabold text-lg uppercase leading-tight">
						{title}
						<NewHere className="ml-2 align-middle" id={href} />
						<TodoMark
							className="ml-2 align-middle"
							id={href}
							kinds={CARD_TODO}
						/>
						{href === "/arcade/lottery" ? (
							<SectionCount
								className="ml-2 align-middle"
								sections={["lottery"]}
							/>
						) : null}
					</CardTitle>
					<CardDescription>
						<CurrencyText>{description}</CurrencyText>
					</CardDescription>
					<CardAction>
						<CardArt src={art} />
					</CardAction>
				</CardHeader>
				<CardContent className="mt-auto space-y-1">
					<HubStatus game={game} />
				</CardContent>
			</Card>
		</Link>
	);
}

/**
 * The cards side by side, by the room beside the menu and not by the screen: an
 * iPad with the wide menu open has room for one card in a row (#2044).
 */
export function GameGrid({ children }: { children: ReactNode }) {
	return (
		<div className="@container">
			<div className="grid @4xl:grid-cols-3 @xl:grid-cols-2 gap-3">
				{children}
			</div>
		</div>
	);
}

/** The Christmas game, first of all cards; only while it is December. */
export function SleighCard() {
	return (
		<WhileOpen game="sleigh">
			<GameCard
				art="/arcade/sleigh/sleigh.webp"
				description="Drop presents down the chimneys and dodge the rockets. A new route every day in December. No stakes."
				game="sleigh"
				href="/arcade/sleigh"
				title="Smissmas Sleigh Run"
			/>
		</WhileOpen>
	);
}

/** The games without a stake or a draw: open to every player (#1753). */
export function OpenGameCards({
	flags,
}: {
	flags: Pick<FeatureFlags, "fishing" | "mine">;
}) {
	return (
		<>
			<GameCard
				art="/arcade/farm/tf2/fruit/pumpkin.webp"
				description="Grow crops with drips and harvest them for credits and XP. No stakes."
				game="farm"
				href="/arcade/farm"
				title="Titan Farm"
			/>
			<GameCard
				art="/art/site/climb.svg"
				description="Climb today's tower. A new one every day at 00:00 UTC, the same for everyone."
				game="climb"
				href="/arcade/climb"
				title="The Climb"
			/>
			{flags.mine ? (
				<GameCard
					art="/arcade/mine/tf2/mine-cart.webp"
					description="Hit the rock for ore, buy helpers and smelt gold bars for credits and XP. No stakes."
					game="mine"
					href="/arcade/mine"
					title="Australium Mine"
				/>
			) : null}
			{flags.fishing ? (
				<GameCard
					art="/arcade/fishing/tf2/catch-mackerel.webp"
					description="Cast your line, strike when the float dips and reel in 24 things for credits and XP. No stakes."
					game="fishing"
					href="/arcade/fishing"
					title="The Old Pond"
				/>
			) : null}
		</>
	);
}

/** Every game of the arcade. */
export function AllGameCards({ flags }: { flags: FeatureFlags }) {
	return (
		<>
			<GameCard
				art="/art/tf2/skins/resupply-locker.webp"
				description="One free coin a day for three short games. Every play pays gems and XP. Nothing is staked."
				game="daily"
				href="/arcade/daily"
				title="Daily Games"
			/>
			<GameCard
				art="/art/site/lottery.svg"
				description="Weekly draw. One lucky coin per ticket."
				game="lottery"
				href="/arcade/lottery"
				title="Lottery"
			/>
			{flags.bingo ? (
				<GameCard
					art="/art/site/bingo.svg"
					description="A shared draw every half hour. Your first card is free."
					game="bingo"
					href="/arcade/bingo"
					title="Bingo"
				/>
			) : null}
			<GameCard
				art="/art/site/safe.svg"
				description="Pay 5 lucky coins and guess the 4-digit PIN."
				game="safe"
				href="/arcade/breakthesafe"
				title="Break the Safe"
			/>
			<GameCard
				art="/art/tf2/gift.webp"
				description="Host or join item giveaways."
				game="giveaways"
				href="/arcade/giveaways"
				title="Giveaways"
			/>
			<GameCard
				art="/art/site/coinflip.svg"
				description="A 50/50 flip between two players for lucky coins."
				game="coinflips"
				href="/arcade/coinflips"
				title="Coinflips"
			/>
			<GameCard
				art="/art/site/jackpot.svg"
				description="One pot of lucky coins, one winner."
				game="jackpot"
				href="/arcade/jackpot"
				title="Super Jackpot"
			/>
			{flags.roulette ? (
				<GameCard
					art="/art/site/roulette.svg"
					description="Put lucky coins on the board. One wheel spins for the whole table."
					game="roulette"
					href="/arcade/roulette"
					title="Roulette"
				/>
			) : null}
			{flags.blackjack ? (
				<GameCard
					art="/art/site/blackjack.svg"
					description="Beat the dealer to 21, with up to seven players at one table."
					game="blackjack"
					href="/arcade/blackjack"
					title="Blackjack"
				/>
			) : null}
			{flags.poker ? (
				<GameCard
					art="/art/site/poker.svg"
					description="Texas hold'em against other players, up to six at one table."
					game="poker"
					href="/arcade/poker"
					title="Poker"
				/>
			) : null}
			{flags.crash ? (
				<GameCard
					art="/art/site/crash.svg"
					description="Watch the multiplier climb and cash out before it crashes."
					game="crash"
					href="/arcade/crash"
					title="Crash"
				/>
			) : null}
			{flags.mines ? (
				<GameCard
					art="/art/site/mines.svg"
					description="Find the gems and cash out before you hit a mine."
					game="mines"
					href="/arcade/mines"
					title="Mines"
				/>
			) : null}
			{flags.plinko ? (
				<GameCard
					art="/art/site/plinko.svg"
					description="Drop a ball through the pegs and get what its slot pays."
					game="plinko"
					href="/arcade/plinko"
					title="Plinko"
				/>
			) : null}
			{flags.slide ? (
				<GameCard
					art="/art/site/slide.svg"
					description="Pick a target and win when the reel gets that far."
					game="slide"
					href="/arcade/slide"
					title="Slide"
				/>
			) : null}
			<OpenGameCards flags={flags} />
			<GameCard
				art="/arcade/fortune/crate.webp"
				description="Spin, build your maps, then attack and raid other players."
				game="fortune"
				href="/arcade/fortune"
				title="Fort Fortune"
			/>
			{flags.rhythm ? (
				<GameCard
					art="/arcade/rhythm/boombox.webp"
					description="Hit the notes on the beat for 40 seconds. Practice is free."
					game="rhythm"
					href="/arcade/rhythm"
					title="Hold the Beat"
				/>
			) : null}
		</>
	);
}
