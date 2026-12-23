"use client";

import {
	STAFF_XP_SERIES,
	type StaffProfileView,
} from "@hype/contracts/staff-profile";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ShieldIcon } from "lucide-react";

import { EmptyState } from "@/components/admin/kit/surface";
import { useStaffProfile } from "./queries";
import { ServerTimeChart, TopServers } from "./server-time";
import { RecentActions } from "./staff-actions";
import { StaffFollowupsPanel } from "./staff-followups";
import { StaffKpis, SummarySkeleton, TeamLevelCard } from "./staff-summary";
import { SourceBars, WeeklyXpChart } from "./xp-charts";

const hasWeeklyXp = (data: StaffProfileView) =>
	data.weekly.some((w) => STAFF_XP_SERIES.some((s) => w.xp[s] !== 0));

/** Time on servers and top servers, only when they spent any. */
function ServerTime({ data }: { data: StaffProfileView }) {
	const days = data.serverHoursDaily.some((d) => d.hours > 0);
	const top = data.topServers.length > 0;
	if (!(days || top)) {
		return null;
	}
	return (
		<div className="grid gap-4 md:grid-cols-2">
			{days ? <ServerTimeChart days={data.serverHoursDaily} /> : null}
			{top ? <TopServers servers={data.topServers} /> : null}
		</div>
	);
}

function Charts({ data }: { data: StaffProfileView }) {
	const weekly = hasWeeklyXp(data);
	return (
		<div className="grid gap-4 lg:grid-cols-3">
			{weekly ? <WeeklyXpChart weeks={data.weekly} /> : null}
			<SourceBars data={data} wide={!weekly} />
		</div>
	);
}

/**
 * The Staff view of a staff member's profile (#1333), under the header and
 * the Player | Staff switch: Team level, 30-day numbers, Team XP by week and
 * by source, recent actions, time on servers and, for root, follow ups.
 */
export function StaffView({ userId }: { userId: string }) {
	const query = useStaffProfile(userId);
	if (query.isPending) {
		return (
			<div className="space-y-4">
				<SummarySkeleton />
				<Skeleton className="h-72 rounded-xl" />
			</div>
		);
	}
	if (query.isError) {
		return (
			<EmptyState
				hint="Only staff can see it, and only on the profiles of current staff."
				icon={ShieldIcon}
				title="The Staff view could not be loaded"
			/>
		);
	}
	const { data } = query;
	return (
		<div className="space-y-4">
			<p className="text-muted-foreground text-sm">
				Numbers are for the last 30 days against the 30 before.
			</p>
			<TeamLevelCard data={data} />
			<StaffKpis data={data} />
			<Charts data={data} />
			<RecentActions userId={userId} />
			<ServerTime data={data} />
			{data.followups ? (
				<StaffFollowupsPanel followups={data.followups} />
			) : null}
		</div>
	);
}
