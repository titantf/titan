"use client";

import { REBIRTH_BADGES } from "@hype/contracts/rebirth";
import type { ReactNode } from "react";
import { CollectorPanel } from "@/components/progression/collector-panel";
import { LevelBadge, LevelChip } from "@/components/progression/level-badge";
import {
	COLLECTOR_RANKS,
	GRADES,
	METALS,
	tierNumeral,
} from "@/components/progression/level-badge-model";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { RebirthBadgeArt } from "@/components/rebirth/rebirth-badge-art";
import { RebirthMark } from "@/components/rebirth/rebirth-mark";
import { PageContainer, PageHeader } from "@/components/site/page-header";

/** First level of a grade in a tier (levelup.sp). */
const gradeLevel = (tier: number, grade: number) =>
	tier === 1 ? 1 + grade * 25 : 151 + (tier - 2) * 150 + grade * 25;

const SEASON_LEVELS = [1, 4, 5, 15, 30, 50, 100, 150, 300];

const COLLECTOR_SAMPLE_LEVELS = [1, 5, 10, 15, 20, 25];

function Section({
	title,
	note,
	shot,
	children,
}: {
	title: string;
	note?: string;
	shot: string;
	children: ReactNode;
}) {
	return (
		<section className="space-y-3" data-shot={shot}>
			<div>
				<h2 className="font-semibold text-lg">{title}</h2>
				{note ? <p className="text-muted-foreground text-sm">{note}</p> : null}
			</div>
			{children}
		</section>
	);
}

function Cell({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="flex flex-col items-center gap-1">
			{children}
			<span className="text-center text-[11px] text-muted-foreground leading-tight">
				{label}
			</span>
		</div>
	);
}

export function BadgesPreviewBoard() {
	return (
		<PageContainer className="space-y-10">
			<PageHeader
				description="Dev only. Static sample levels."
				title="Level badges"
			/>

			<Section
				note="A grade every 25 levels, six grades per tier. Tiers II to VIII add wings and the tier numeral; VIII wears a crown."
				shot="career"
				title="Career levels"
			>
				<div className="overflow-x-auto">
					<table className="border-separate border-spacing-x-3 border-spacing-y-2">
						<thead>
							<tr>
								<th />
								{GRADES.map((g) => (
									<th
										className="font-medium text-muted-foreground text-xs"
										key={g}
									>
										{g}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{[1, 2, 3, 4, 5, 6, 7, 8].map((tier) => (
								<tr key={tier}>
									<th className="pr-2 text-right font-medium text-muted-foreground text-xs">
										Tier {tierNumeral(tier)}
									</th>
									{GRADES.map((g, grade) => (
										<td className="text-center" key={g}>
											<LevelBadge
												kind="career"
												level={gradeLevel(tier, grade)}
												size={52}
											/>
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</Section>

			<Section
				note="From level 1201, a step every 100 levels: five metals of five stars. The last step, Diamond with five stars, has a rim in the 2026 colours."
				shot="prestige"
				title="Career prestige"
			>
				<div className="grid grid-cols-5 gap-x-3 gap-y-4 sm:w-fit">
					{Array.from({ length: 25 }, (_, step) => {
						const level = 1201 + step * 100;
						return (
							<Cell
								key={level}
								label={`${METALS[Math.floor(step / 5)]} ${"★".repeat((step % 5) + 1)}`}
							>
								<LevelBadge kind="career" level={level} size={56} />
							</Cell>
						);
					})}
				</div>
			</Section>

			<Section
				note="The card takes the season's colours. Its rim turns bronze at 5, silver at 15, gold at 30 and the 2026 colours at 50. Past 50, every 50 levels adds a season prestige star."
				shot="season"
				title="Season levels"
			>
				<div className="space-y-4">
					{[
						["Default season", ""],
						["Christmas", "level-season-christmas"],
					].map(([title, cls]) => (
						<div className={cls} key={title}>
							<p className="mb-2 font-medium text-muted-foreground text-xs">
								{title}
							</p>
							<div className="flex flex-wrap gap-4">
								{SEASON_LEVELS.map((level) => (
									<Cell key={level} label={`Level ${level}`}>
										<LevelBadge kind="season" level={level} size={56} />
									</Cell>
								))}
							</div>
						</div>
					))}
				</div>
			</Section>

			<Section
				note="One point per unique item or card, a bonus for each finished section or series. A new rank every five levels; owning everything is Completionist (2026 colours)."
				shot="collector"
				title="Collector levels"
			>
				<div className="space-y-5">
					{(["items", "cards"] as const).map((kind) => (
						<div className="flex flex-wrap gap-4" key={kind}>
							{COLLECTOR_SAMPLE_LEVELS.map((level) => (
								<Cell
									key={level}
									label={`${COLLECTOR_RANKS[Math.min(5, Math.floor(level / 5))]} ${level}`}
								>
									<LevelBadge kind={kind} level={level} size={56} />
								</Cell>
							))}
							<Cell label="Completionist">
								<LevelBadge complete kind={kind} level={31} size={56} />
							</Cell>
						</div>
					))}
					<div className="grid gap-3 lg:grid-cols-2">
						<CollectorPanel
							kind="items"
							sets={[
								{ owned: 40, total: 40 },
								{ owned: 22, total: 60 },
								{ owned: 51, total: 80 },
								{ owned: 9, total: 30 },
							]}
						/>
						<CollectorPanel
							kind="cards"
							sets={[
								{ owned: 9, total: 9 },
								{ owned: 6, total: 9 },
								{ owned: 2, total: 12 },
							]}
						/>
					</div>
				</div>
			</Section>

			<Section
				note="The mark before a level after a rebirth, and the badges at 1, 2, 3, 4, 5, 10, 25 and 50 rebirths."
				shot="rebirth"
				title="Rebirth"
			>
				<div className="flex flex-wrap items-center gap-4">
					<RebirthMark count={1} />
					<RebirthMark count={4} size="md" />
					<RebirthMark count={12} size="lg" />
					<CareerLevelChip level={245} rebirths={4} />
				</div>
				<div className="flex flex-wrap gap-4">
					{REBIRTH_BADGES.map((count) => (
						<Cell key={count} label={String(count)}>
							<RebirthBadgeArt rebirths={count} />
						</Cell>
					))}
					<Cell label="Not earned">
						<RebirthBadgeArt earned={false} rebirths={50} />
					</Cell>
				</div>
			</Section>

			<Section shot="sizes" title="Sizes">
				<div className="flex flex-wrap items-end gap-6">
					{[16, 24, 32, 48, 72, 112].map((size) => (
						<Cell key={size} label={`${size} px`}>
							<div className="flex items-end gap-1.5">
								<LevelBadge kind="career" level={812} size={size} />
								<LevelBadge kind="career" level={3650} size={size} />
								<LevelBadge kind="season" level={160} size={size} />
							</div>
						</Cell>
					))}
				</div>
			</Section>

			<Section shot="context" title="In context">
				<div className="grid gap-4 lg:grid-cols-2">
					<div className="space-y-2 rounded-xl bg-tint p-4 text-sm">
						<p className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
							Chat
						</p>
						{[
							["Kettle Drum", 812, "anyone up for a round on upward?"],
							["PootMan", 3650, "gg, that last push was clean"],
							["Fresh Recruit", 7, "how do I get the santa hat?"],
						].map(([name, level, line]) => (
							<p className="flex items-center gap-2" key={String(name)}>
								<LevelChip level={Number(level)} />
								<span className="font-semibold">{name}</span>
								<span className="text-muted-foreground">{line}</span>
							</p>
						))}
					</div>
					<div className="rounded-xl bg-tint p-4 text-sm">
						<p className="mb-2 font-medium text-muted-foreground text-xs uppercase tracking-wide">
							Season leaderboard
						</p>
						{[
							[1, "PootMan", 160, 3650],
							[2, "Kettle Drum", 37, 812],
							[3, "Lecubon", 12, 240],
						].map(([rank, name, season, career]) => (
							<div
								className="flex items-center gap-3 border-t py-2 first:border-t-0"
								key={String(name)}
							>
								<span className="w-4 text-right text-muted-foreground tabular-nums">
									{rank}
								</span>
								<span className="min-w-0 flex-1 truncate font-medium">
									{name}
								</span>
								<LevelChip kind="season" level={Number(season)} />
								<LevelChip level={Number(career)} />
							</div>
						))}
					</div>
					<div className="flex items-center gap-4 rounded-xl bg-tint p-4 lg:col-span-2">
						<div className="grid size-16 place-items-center rounded-full bg-muted font-bold text-xl">
							K
						</div>
						<div className="min-w-0 flex-1">
							<p className="font-semibold text-xl">Kettle Drum</p>
							<p className="text-muted-foreground text-sm">
								Profile header: season and career side by side
							</p>
						</div>
						<Cell label="Season">
							<LevelBadge kind="season" level={37} size={64} />
						</Cell>
						<Cell label="Career">
							<LevelBadge kind="career" level={812} size={64} />
						</Cell>
					</div>
				</div>
			</Section>
		</PageContainer>
	);
}
