"use client";

import {
	COUNTED_MEMBERS,
	GUILD_BASE_SEATS,
} from "@hype/contracts/guilds-rules";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import type { GuildLinks } from "../guilds-nav";
import { GuildsNav } from "../guilds-nav";
import { guildVars } from "../parts";
import { CountedFigures } from "../rules-drawn/figures";
import type { BoardPeriod, GuildsBoard } from "../types";
import { BannerPodium } from "./banner-podium";
import { BoardRows } from "./board-rows";

export const PERIODS: {
	id: BoardPeriod;
	line: string;
	score: string;
	title: string;
}[] = [
	{
		id: "week",
		line: `A guild's score is its best ${COUNTED_MEMBERS} members this week.`,
		score: "Points",
		title: "This week",
	},
	{
		id: "season",
		line: "The season adds up each week's score.",
		score: "Season points",
		title: "This season",
	},
	{
		id: "all",
		line: "All time ranks by guild XP: contracts, rivals and podiums.",
		score: "Guild XP",
		title: "All time",
	},
];

/** The fair-score rule next to the board: fifty figures, fifteen lit. */
export function FairScore({
	figures = true,
	line,
}: {
	/** False where the best-15 rule does not apply (all time). */
	figures?: boolean;
	line: string;
}) {
	return (
		<div className="bg-tint flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3">
			{figures ? (
				<CountedFigures
					counted={COUNTED_MEMBERS}
					showText={false}
					total={GUILD_BASE_SEATS}
				/>
			) : null}
			<p className="text-muted-foreground text-sm">{line}</p>
		</div>
	);
}

/**
 * All guilds: tabs for the week, the season and all time, the top three
 * as a podium of banners, then the rest with their movement since yesterday.
 */
export function BoardView({
	accent,
	board,
	hrefFor,
	links,
	onPeriodChange,
	period,
}: {
	/** The viewer's guild colour, for the lit figures; else the site accent. */
	accent?: string;
	board: GuildsBoard;
	hrefFor: (tag: string) => string;
	links: GuildLinks;
	onPeriodChange: (period: BoardPeriod) => void;
	period: BoardPeriod;
}) {
	const meta = PERIODS.find((p) => p.id === period) ?? PERIODS[0];
	return (
		<PageContainer className="space-y-6">
			{links.hq ? <GuildsNav current="board" links={links} /> : null}
			<PageHeader
				className="pb-0"
				description="Teams made by players. A new race every Monday."
				title="Guilds"
			/>
			<Tabs
				onValueChange={(value) => onPeriodChange(value as BoardPeriod)}
				value={period}
			>
				<TabsList>
					{PERIODS.map((p) => (
						<TabsTrigger key={p.id} value={p.id}>
							{p.title}
						</TabsTrigger>
					))}
				</TabsList>
			</Tabs>
			<div className="space-y-6" style={guildVars(accent ?? "var(--brand)")}>
				<FairScore figures={period !== "all"} line={meta?.line ?? ""} />
				<BannerPodium
					hrefFor={hrefFor}
					rows={board.rows}
					scoreLabel={meta?.score ?? "Points"}
				/>
				<BoardRows
					hrefFor={hrefFor}
					mine={board.mine}
					rows={board.rows.slice(3)}
					scoreLabel={meta?.score ?? "Points"}
					showCounted={period !== "all"}
					showOpen={!board.mine}
				/>
			</div>
		</PageContainer>
	);
}
