"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { searchWords } from "@hype/contracts/search-words";
import { Badge } from "@hype/ui/components/badge";
import { Progress } from "@hype/ui/components/progress";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import type { Route } from "next";
import Image from "next/image";
import { Highlight } from "@/components/site/highlight";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { RelativeTime } from "@/components/site/relative-time";
import { searchLevels } from "./battlepass-search";
import { formatLongDate } from "./format";
import { Section, SectionEmpty } from "./section";
import type { BattlepassDetail, RewardItem } from "./types";

function RewardTile({
	item,
	words,
}: {
	item: RewardItem;
	words: readonly string[];
}) {
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<span className="bg-muted/40 hover:bg-muted inline-flex size-14 items-center justify-center rounded-md border p-1" />
				}
			>
				<Image
					alt={plainText(item.name)}
					className="size-12 object-contain"
					height={48}
					src={item.image}
					unoptimized
					width={48}
				/>
			</TooltipTrigger>
			<TooltipContent className="max-w-64 text-center">
				<p className="font-medium">
					<span className="text-muted-foreground">
						<Highlight text={item.quality} words={words} />
					</span>{" "}
					<Highlight text={plainText(item.name)} words={words} />
				</p>
				{item.description ? (
					<p className="mt-1 text-xs opacity-80">{item.description}</p>
				) : null}
			</TooltipContent>
		</Tooltip>
	);
}

function LevelCell({
	level,
	items,
	reached,
	words,
}: {
	level: number;
	items: RewardItem[];
	reached: boolean;
	words: readonly string[];
}) {
	return (
		<div
			className={`flex flex-col gap-2 rounded-lg border p-2 ${reached ? "bg-muted/60" : ""}`}
		>
			<span className="text-muted-foreground font-mono text-xs">
				Level {level}
			</span>
			<div className="flex min-h-14 flex-wrap gap-1.5">
				{items.length === 0 ? (
					<span className="text-muted-foreground text-xs">—</span>
				) : (
					items.map((item) => (
						<RewardTile item={item} key={item.key} words={words} />
					))
				)}
			</div>
		</div>
	);
}

/**
 * Reward track of one battle pass. `query` (`?q=`) keeps the levels with a
 * matching reward (see `searchLevels`).
 */
export function BattlepassTrack({
	detail,
	query = "",
}: {
	detail: BattlepassDetail;
	query?: string;
}) {
	const { campaign, progress } = detail;
	const reachedLevel = progress?.level ?? -1;
	const words = searchWords(query);
	const levels = searchLevels(detail.levels, query);
	const path = `/battlepass/${campaign.slug}` as Route;
	return (
		<Section
			action={
				progress ? (
					<div className="w-40 space-y-1">
						<div className="flex justify-between text-xs">
							<span>Swords</span>
							<span className="font-mono tabular-nums">
								{progress.swords}/{progress.maxSwords}
							</span>
						</div>
						<Progress
							aria-label="Swords"
							value={(progress.swords / progress.maxSwords) * 100}
						/>
					</div>
				) : null
			}
			description={
				<span title={`${formatLongDate(campaign.endsAt)}`}>
					{campaign.ended ? "Ended" : "Ends"}{" "}
					<RelativeTime date={campaign.endsAt} />
				</span>
			}
			title={
				<span className="flex items-center gap-2">
					{campaign.name} Battle Pass
					{progress ? <Badge>Level {progress.level}</Badge> : null}
				</span>
			}
		>
			{detail.levels.length === 0 ? (
				<SectionEmpty>No rewards in this battle pass yet.</SectionEmpty>
			) : (
				<div className="space-y-3 p-3">
					<div className="max-w-xl space-y-2">
						<ListSearch
							label="Search rewards"
							placeholder="Search rewards by item name or level"
						/>
						<SearchSummary
							clearHref={path}
							count={levels.length}
							noun={["level", "levels"]}
							query={words.length > 0 ? query : ""}
						/>
					</div>
					{levels.length === 0 ? (
						<NoMatches clearHref={path} query={query} what="rewards" />
					) : (
						<Tabs defaultValue="horizontal">
							<TabsList>
								<TabsTrigger value="horizontal">Horizontal</TabsTrigger>
								<TabsTrigger value="vertical">Vertical</TabsTrigger>
							</TabsList>
							<TabsContent className="pt-3" value="horizontal">
								<div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
									{levels.map((l) => (
										<LevelCell
											items={l.items}
											key={l.level}
											level={l.level}
											reached={l.level <= reachedLevel}
											words={words}
										/>
									))}
								</div>
							</TabsContent>
							<TabsContent className="pt-3" value="vertical">
								<ol className="divide-y rounded-lg border">
									{levels.map((l) => (
										<li
											className={`flex items-center gap-4 px-3 py-2 ${l.level <= reachedLevel ? "bg-muted/60" : ""}`}
											key={l.level}
										>
											<span className="text-muted-foreground w-16 shrink-0 font-mono text-xs">
												Level {l.level}
											</span>
											<div className="flex flex-wrap gap-1.5">
												{l.items.length === 0 ? (
													<span className="text-muted-foreground text-xs">
														—
													</span>
												) : (
													l.items.map((item) => (
														<RewardTile
															item={item}
															key={item.key}
															words={words}
														/>
													))
												)}
											</div>
										</li>
									))}
								</ol>
							</TabsContent>
						</Tabs>
					)}
				</div>
			)}
		</Section>
	);
}
