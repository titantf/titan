"use client";

import { adminXpForLevel } from "@hype/contracts/admin-xp";
import type {
	StaffPeriodCount,
	StaffProfileView,
} from "@hype/contracts/staff-profile";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";

import { Panel, StatTile } from "@/components/admin/kit/surface";
import { shareOf } from "@/components/admin-xp/level-bar";
import { Num } from "@/components/core/num";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";
import { RelativeTime } from "@/components/site/relative-time";
import { formatViewerDate } from "@/lib/utc";
import { chartTint, chartVar } from "./source-style";

const ROLE_LABELS: Record<string, string> = {
	admin: "Admin",
	mod: "Moderator",
	root: "Owner",
};

const roleLabel = (role: string) => ROLE_LABELS[role] ?? role;

/** Since when they are on the team, and their last action. The role is in the title above. */
function TeamDates({ data }: { data: StaffProfileView }) {
	const { lastActionAt, staffSince } = data;
	if (!(lastActionAt || staffSince)) {
		return null;
	}
	return (
		<p className="text-muted-foreground text-xs">
			{staffSince ? `On the team since ${formatViewerDate(staffSince)}` : null}
			{staffSince && lastActionAt ? " · " : null}
			{lastActionAt ? (
				<RelativeTime
					date={lastActionAt}
					prefix={staffSince ? "last action" : "Last action"}
					withTitle
				/>
			) : null}
		</p>
	);
}

/** Their admin badge, rank and level, the way to the next level, and since when. */
export function TeamLevelCard({ data }: { data: StaffProfileView }) {
	const { summary } = data;
	const from = adminXpForLevel(summary.level);
	const to = summary.nextLevelXp;
	const share = shareOf(summary.xp, from, to);
	return (
		<Panel className="flex items-center gap-4">
			<StaffLevelBadge
				decorative
				kind="admin"
				level={summary.level}
				rank={summary.rank}
				size={64}
			/>
			<div className="min-w-0 flex-1 space-y-2">
				<p className="flex flex-wrap items-baseline gap-x-2 font-display font-extrabold text-xl leading-tight">
					<span className="text-muted-foreground">{roleLabel(data.role)}</span>
					<span>{summary.rankName}</span>
					<span>
						Lv <Num value={summary.level} />
					</span>
				</p>
				<div
					aria-label={`Team XP toward level ${summary.level + 1}`}
					aria-valuemax={to}
					aria-valuemin={from}
					aria-valuenow={Math.min(summary.xp, to)}
					className="h-2 w-full overflow-hidden rounded-full bg-muted"
					role="progressbar"
				>
					<div
						className="h-full rounded-full bg-brand transition-[width]"
						style={{ width: `${share * 100}%` }}
					/>
				</div>
				<p className="text-muted-foreground text-sm tabular-nums">
					<span className="font-medium text-foreground">
						<Num value={summary.xp} />
					</span>{" "}
					/ <Num value={to} /> XP to Lv <Num value={summary.level + 1} />
				</p>
				<TeamDates data={data} />
			</div>
		</Panel>
	);
}

/** Up or down against the 30 days before. */
function Delta({ count }: { count: StaffPeriodCount }) {
	if (count.previous <= 0) {
		return <span>None the 30 days before</span>;
	}
	const change = Math.round(
		((count.value - count.previous) / count.previous) * 100
	);
	if (change === 0) {
		return <span>Same as the 30 days before</span>;
	}
	const up = change > 0;
	const color = up ? 4 : 2;
	const Icon = up ? ArrowUpIcon : ArrowDownIcon;
	return (
		<span className="inline-flex flex-wrap items-center gap-1.5">
			<span
				className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium tabular-nums"
				style={{ backgroundColor: chartTint(color), color: chartVar(color) }}
			>
				<Icon aria-hidden className="size-3" />
				<span className="sr-only">{up ? "Up" : "Down"}</span>
				{Math.abs(change)}%
			</span>
			<span>
				vs <Num value={Math.round(count.previous)} /> before
			</span>
		</span>
	);
}

/** The four 30-day numbers: actions, appeals, tickets, hours on servers. */
export function StaffKpis({ data }: { data: StaffProfileView }) {
	const tiles = [
		{ count: data.counts.actions, label: "Actions (30 days)" },
		{ count: data.counts.appeals, label: "Appeals decided" },
		{ count: data.counts.tickets, label: "Tickets closed" },
		{ count: data.counts.serverHours, label: "Hours on servers (30 days)" },
	];
	return (
		<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
			{tiles.map((t) => (
				<StatTile
					hint={<Delta count={t.count} />}
					key={t.label}
					label={t.label}
					value={<Num value={Math.round(t.count.value)} />}
				/>
			))}
		</div>
	);
}

const TILE_KEYS = ["actions", "appeals", "tickets", "hours"];

/** The level card and the numbers while they load. */
export function SummarySkeleton() {
	return (
		<div aria-busy="true" className="space-y-4">
			<span className="sr-only">Loading</span>
			<Panel className="flex items-center gap-4">
				<Skeleton className="size-16 shrink-0 rounded-full" />
				<div className="min-w-0 flex-1 space-y-2">
					<Skeleton className="h-6 w-56 max-w-full" />
					<Skeleton className="h-2 w-full" />
					<Skeleton className="h-4 w-72 max-w-full" />
				</div>
			</Panel>
			<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
				{TILE_KEYS.map((k) => (
					<Skeleton className="h-24 rounded-xl" key={k} />
				))}
			</div>
		</div>
	);
}
