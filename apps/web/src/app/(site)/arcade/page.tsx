import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { FarmTeaser } from "@/components/arcade/farm/farm-teaser";
import { Countdown } from "@/components/casino/countdown";
import { ordinal } from "@/components/casino/format";
import type {
	CasinoLeaderboardRow,
	CasinoOverview,
} from "@/components/casino/types";
import { UserChip } from "@/components/casino/user-chip";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { CardArt } from "@/components/site/card-art";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { NewHere, SectionVisit } from "@/components/site/section-visit";
import { apiGet, apiGetPublic } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Titan's arcade for TF2 players: the weekly Lottery, Break the Safe, item Coinflips, Super Jackpot, giveaways, Titan Farm, The Climb and the top arcade players.",
	path: "/arcade",
	title: "Arcade",
});

function GameCard({
	href,
	art,
	title,
	description,
	stat,
	credits = false,
	footer,
}: {
	href: Route;
	/** A file in public/art (see CardArt). */
	art: string;
	title: string;
	description: string;
	stat?: React.ReactNode;
	/** The stat is a credit amount: the coin shows before it. */
	credits?: boolean;
	footer?: React.ReactNode;
}) {
	return (
		<Link className="group" href={href}>
			<Card className="h-full transition-colors group-hover:bg-tint-strong">
				<CardHeader className="gap-x-3">
					<CardTitle className="font-display font-extrabold text-lg uppercase leading-tight">
						{title}
						<NewHere className="ml-2 align-middle" id={href} />
					</CardTitle>
					<CardDescription>{description}</CardDescription>
					<CardAction>
						<CardArt src={art} />
					</CardAction>
				</CardHeader>
				{stat || footer ? (
					<CardContent className="space-y-1">
						{stat ? (
							<p className="flex items-center gap-2 font-mono font-semibold text-2xl tabular-nums">
								{credits ? <CreditsIcon className="size-6" /> : null}
								{stat}
								{credits ? <span className="sr-only"> credits</span> : null}
							</p>
						) : null}
						{footer ? (
							<p className="text-muted-foreground text-xs">{footer}</p>
						) : null}
					</CardContent>
				) : null}
			</Card>
		</Link>
	);
}

export default async function ArcadePage() {
	const [overview, leaderboard] = await Promise.all([
		apiGet<CasinoOverview>("/api/casino/overview"),
		apiGetPublic<{ items: CasinoLeaderboardRow[] }>(
			"/api/casino/leaderboard",
			{},
			{ revalidate: 60 }
		),
	]);
	return (
		<PageContainer className="space-y-6">
			<JsonLd data={breadcrumbList([{ name: "Arcade", path: "/arcade" }])} />
			<PageHeader
				description="Grow a crop on Titan Farm, spend lucky coins earned on the servers, flip items and host giveaways. Every game that picks a winner is provably fair."
				title="Arcade"
			/>
			<FarmTeaser />
			<SectionVisit section="arcade">
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					<GameCard
						art="/art/site/lottery.svg"
						credits
						description="Weekly draw. One lucky coin per ticket."
						footer={
							<>
								Lottery #{overview.lottery.number} ·{" "}
								<Num value={overview.lottery.ticketCount} /> tickets · draws in{" "}
								<Countdown to={overview.lottery.drawAt} />
							</>
						}
						href="/arcade/lottery"
						stat={<Credits cents={overview.lottery.pot} />}
						title="Lottery"
					/>
					<GameCard
						art="/art/site/safe.svg"
						credits
						description="Guess the 4-digit PIN for 5 lucky coins."
						footer={`The ${ordinal(overview.safe.number)} safe · ${formatNumber(overview.safe.attemptCount)} attempts`}
						href="/arcade/breakthesafe"
						stat={<Credits cents={overview.safe.pot} />}
						title="Break the Safe"
					/>
					<GameCard
						art="/art/tf2/gift.webp"
						credits
						description="Host or join item giveaways."
						footer={`${formatNumber(overview.giveaways.active)} active giveaways`}
						href="/arcade/giveaways"
						stat={<Credits cents={overview.giveaways.pot} />}
						title="Giveaways"
					/>
					<GameCard
						art="/art/site/coinflip.svg"
						description="1v1 item flips within ±3% of the host's wager."
						href="/arcade/coinflips"
						title="Coinflips"
					/>
					<GameCard
						art="/art/site/jackpot.svg"
						description="Pool items; your share is your chance."
						href="/arcade/jackpot"
						title="Super Jackpot"
					/>
					<GameCard
						art="/arcade/farm/tf2/fruit/pumpkin.webp"
						description="Grow crops with drips and harvest them for credits and XP. No stakes."
						href="/arcade/farm"
						title="Titan Farm"
					/>
					<GameCard
						art="/art/site/climb.svg"
						description="Climb today's tower. A new one every day at 00:00 UTC, the same for everyone."
						href="/arcade/climb"
						title="The Climb"
					/>
					<GameCard
						art="/arcade/fortune/crate.webp"
						description="Spin, build your maps, then attack and raid other players."
						href="/arcade/fortune"
						title="Fort Fortune"
					/>
				</div>
			</SectionVisit>

			<Card>
				<CardHeader>
					<CardTitle>Arcade leaderboards</CardTitle>
					<CardDescription>
						Top players by score and their arcade record.
					</CardDescription>
				</CardHeader>
				<CardContent className="px-0">
					{leaderboard.items.length === 0 ? (
						<p className="px-6 py-8 text-center text-muted-foreground text-sm">
							No players yet.
						</p>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="w-10 pl-6">#</TableHead>
									<TableHead>Name</TableHead>
									<TableHead className="text-right">Coinflip wins</TableHead>
									<TableHead className="text-right">Coinflip losses</TableHead>
									<TableHead className="text-right">Jackpot wins</TableHead>
									<TableHead className="text-right">Safes opened</TableHead>
									<TableHead className="pr-6 text-right">
										Lotteries won
									</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{leaderboard.items.map((row) => (
									<TableRow key={row.user.id}>
										<TableCell className="pl-6 font-mono text-muted-foreground text-xs">
											{row.rank}
										</TableCell>
										<TableCell>
											<UserChip user={row.user} />
										</TableCell>
										<TableCell
											className={cn(
												"text-right font-mono tabular-nums",
												row.coinflipWins > 0 && "text-success"
											)}
										>
											<Num value={row.coinflipWins} />
										</TableCell>
										<TableCell
											className={cn(
												"text-right font-mono tabular-nums",
												row.coinflipLosses > 0 && "text-destructive"
											)}
										>
											<Num value={row.coinflipLosses} />
										</TableCell>
										<TableCell
											className={cn(
												"text-right font-mono tabular-nums",
												row.jackpotWins > 0 && "text-success"
											)}
										>
											<Num value={row.jackpotWins} />
										</TableCell>
										<TableCell className="text-right font-mono tabular-nums">
											<Num value={row.safesOpened} />
										</TableCell>
										<TableCell className="pr-6 text-right font-mono tabular-nums">
											<Num value={row.lotteriesWon} />
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					)}
				</CardContent>
			</Card>
			<div className="flex justify-end">
				<Link
					className={buttonVariants({ size: "sm", variant: "ghost" })}
					href="/leaderboards"
				>
					All leaderboards
				</Link>
			</div>
		</PageContainer>
	);
}
