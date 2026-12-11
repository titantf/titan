import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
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
import type { LucideIcon } from "lucide-react";
import {
	BoxIcon,
	CoinsIcon,
	GiftIcon,
	LockKeyholeIcon,
	MountainIcon,
	SproutIcon,
	TicketIcon,
	TrophyIcon,
} from "lucide-react";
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
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGet, apiGetPublic } from "@/lib/api";
import { formatCredits, formatNumber } from "@/lib/format";

export const metadata: Metadata = {
	description:
		"Games for lucky coins, items and harvests. Every game that picks a winner is provably fair.",
	title: "Arcade",
};

function GameCard({
	href,
	icon: Icon,
	title,
	description,
	stat,
	credits = false,
	footer,
}: {
	href: Route;
	icon: LucideIcon;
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
				<CardHeader>
					<div className="flex items-center gap-2">
						<Icon className="size-4 text-muted-foreground" />
						<CardTitle>{title}</CardTitle>
					</div>
					<CardDescription>{description}</CardDescription>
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
			<PageHeader
				description="Grow a crop on Titan Farm, spend lucky coins earned on the servers, flip items and host giveaways. Every game that picks a winner is provably fair."
				title="Arcade"
			/>
			<FarmTeaser />
			<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				<GameCard
					credits
					description="Weekly draw. One lucky coin per ticket."
					footer={
						<>
							Lottery #{overview.lottery.number} ·{" "}
							{formatNumber(overview.lottery.ticketCount)} tickets · draws in{" "}
							<Countdown to={overview.lottery.drawAt} />
						</>
					}
					href="/arcade/lottery"
					icon={TicketIcon}
					stat={formatCredits(overview.lottery.pot)}
					title="Lottery"
				/>
				<GameCard
					credits
					description="Guess the 4-digit PIN for 5 lucky coins."
					footer={`The ${ordinal(overview.safe.number)} safe · ${formatNumber(overview.safe.attemptCount)} attempts`}
					href="/arcade/breakthesafe"
					icon={LockKeyholeIcon}
					stat={formatCredits(overview.safe.pot)}
					title="Break the Safe"
				/>
				<GameCard
					credits
					description="Host or join item giveaways."
					footer={`${formatNumber(overview.giveaways.active)} active giveaways`}
					href="/arcade/giveaways"
					icon={GiftIcon}
					stat={formatCredits(overview.giveaways.pot)}
					title="Giveaways"
				/>
				<GameCard
					description="1v1 item flips within ±3% of the host's wager."
					href="/arcade/coinflips"
					icon={CoinsIcon}
					title="Coinflips"
				/>
				<GameCard
					description="Pool items; your share is your chance."
					href="/arcade/jackpot"
					icon={TrophyIcon}
					title="Super Jackpot"
				/>
				<GameCard
					description="Open crates and chests."
					href="/arcade/chests"
					icon={BoxIcon}
					title="Chests"
				/>
				<GameCard
					description="Grow crops with drips and harvest them for credits and XP. No stakes."
					href="/arcade/farm"
					icon={SproutIcon}
					title="Titan Farm"
				/>
				<GameCard
					description="Climb today's tower. A new one every day at 00:00 UTC, the same for everyone."
					href="/arcade/climb"
					icon={MountainIcon}
					title="The Climb"
				/>
			</div>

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
											{formatNumber(row.coinflipWins)}
										</TableCell>
										<TableCell
											className={cn(
												"text-right font-mono tabular-nums",
												row.coinflipLosses > 0 && "text-destructive"
											)}
										>
											{formatNumber(row.coinflipLosses)}
										</TableCell>
										<TableCell
											className={cn(
												"text-right font-mono tabular-nums",
												row.jackpotWins > 0 && "text-success"
											)}
										>
											{formatNumber(row.jackpotWins)}
										</TableCell>
										<TableCell className="text-right font-mono tabular-nums">
											{formatNumber(row.safesOpened)}
										</TableCell>
										<TableCell className="pr-6 text-right font-mono tabular-nums">
											{formatNumber(row.lotteriesWon)}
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
