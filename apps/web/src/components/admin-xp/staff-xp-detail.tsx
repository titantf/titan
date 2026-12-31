"use client";

import {
	ADMIN_XP_SOURCE_NAMES,
	type AdminXpSummary,
	adminXpForLevel,
} from "@hype/contracts/admin-xp";

import { LoadError } from "@/components/admin/kit/load-error";
import { Person } from "@/components/admin/kit/person";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ViewProfileButton } from "@/components/admin/kit/view-profile-button";
import { RowsSkeleton } from "@/components/admin/people/list-states";
import { AdminRankBadge } from "@/components/admin-xp/rank-badge";
import { Num } from "@/components/core/num";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";
import { uniqueItems } from "@/components/site/infinite-list";
import { EventHistory } from "./event-history";
import { LevelBar } from "./level-bar";
import { useAdminXpDetail, useTeam } from "./queries";

/** Who this is, their rank and level, and the three numbers that matter. */
function SummaryPanels({
	self,
	summary,
}: {
	self: boolean;
	summary: AdminXpSummary;
}) {
	const team = useTeam();
	const member = team.data?.items.find((m) => m.id === summary.userId);
	let sub = summary.steamId ?? "";
	if (self) {
		sub = "You";
	} else if (team.isSuccess && !member) {
		sub = "No longer on the team";
	}
	const capped = summary.today.xp >= summary.today.cap;
	return (
		<div className="grid gap-3 md:grid-cols-3">
			<Panel className="space-y-3">
				<Person
					avatar={member?.image}
					id={summary.userId}
					name={member?.name ?? summary.name ?? "Staff member"}
					steamId={summary.steamId}
					sub={sub}
				/>
				{/* The level's own badge (#1240), its number inside. */}
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex items-center gap-3">
						<StaffLevelBadge
							kind="admin"
							level={summary.level}
							rank={summary.rank}
							size={56}
						/>
						<AdminRankBadge
							badge={{
								level: summary.level,
								rank: summary.rank,
								rankName: summary.rankName,
							}}
						/>
					</div>
					<ViewProfileButton steamId={summary.steamId} />
				</div>
			</Panel>
			<Panel className="space-y-2">
				<div className="text-muted-foreground text-sm">
					Total, level {summary.level}
				</div>
				<div className="font-display font-extrabold text-3xl tabular-nums leading-none">
					<Num suffix=" XP" value={summary.xp} />
				</div>
				<LevelBar
					from={adminXpForLevel(summary.level)}
					label={`XP toward level ${summary.level + 1}`}
					to={summary.nextLevelXp}
					xp={summary.xp}
				/>
			</Panel>
			<Panel className={capped ? "space-y-2 bg-warning/15" : "space-y-2"}>
				<div className="text-muted-foreground text-sm">Today (UTC)</div>
				<div className="font-display font-extrabold text-3xl tabular-nums leading-none">
					<Num value={summary.today.xp} />
					<span className="font-semibold text-base text-muted-foreground">
						{" "}
						/ <Num value={summary.today.cap} />
					</span>
				</div>
				<LevelBar
					label="XP today toward the daily cap"
					to={summary.today.cap}
					tone="warning"
					xp={summary.today.xp}
				/>
				{capped ? (
					<p className="text-warning text-xs">
						Daily cap reached: more work today earns no XP until 00:00 UTC.
					</p>
				) : null}
			</Panel>
		</div>
	);
}

/** XP and actions per source, largest first. */
function SourceBreakdown({ summary }: { summary: AdminXpSummary }) {
	const rows = [...summary.bySource]
		.filter((s) => s.count > 0 || s.xp !== 0)
		.sort((a, b) => b.xp - a.xp);
	const top = Math.max(1, ...rows.map((r) => r.xp));
	return (
		<Panel className="space-y-3">
			<PanelTitle
				hint="All time, after take-backs"
				title="Where the XP came from"
			/>
			{rows.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No XP from any source yet.
				</p>
			) : (
				<ul className="space-y-2.5">
					{rows.map((s) => (
						<li className="space-y-1" key={s.source}>
							<div className="flex items-baseline justify-between gap-3 text-sm">
								<span className="min-w-0 truncate">
									{ADMIN_XP_SOURCE_NAMES[s.source] ?? s.source}
								</span>
								<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
									<Num value={s.count} /> {s.count === 1 ? "action" : "actions"}
									{" · "}
									<span className="font-medium text-foreground">
										<Num suffix=" XP" value={s.xp} />
									</span>
								</span>
							</div>
							<div
								aria-hidden
								className="h-1.5 overflow-hidden rounded-full bg-muted"
							>
								<div
									className="h-full rounded-full bg-brand"
									style={{ width: `${(Math.max(0, s.xp) / top) * 100}%` }}
								/>
							</div>
						</li>
					))}
				</ul>
			)}
		</Panel>
	);
}

/**
 * One staff member's admin XP: who, rank and level, today against the cap,
 * the per-source breakdown and the endless history (the API pages with a
 * cursor).
 */
export function StaffXpDetail({
	self,
	userId,
}: {
	self: boolean;
	userId: string;
}) {
	const detail = useAdminXpDetail(userId);

	if (detail.isPending) {
		return <RowsSkeleton rows={6} />;
	}
	if (detail.isError) {
		return (
			<LoadError
				error={detail.error}
				onRetry={() => detail.refetch()}
				title="Could not load this staff member's team XP"
			/>
		);
	}
	const { pages } = detail.data;
	const { summary } = pages[0];
	const events = uniqueItems(
		pages.map((p) => ({ items: p.events })),
		(e) => e.id
	);
	return (
		<>
			<SummaryPanels self={self} summary={summary} />
			<div className="grid gap-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-start">
				<SourceBreakdown summary={summary} />
				<EventHistory events={events} query={detail} />
			</div>
		</>
	);
}
