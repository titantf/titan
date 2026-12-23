import { hasRole } from "@hype/auth/role-rank";
import type { AdminOverview } from "@hype/contracts/admin";
import {
	ADMIN_OVERVIEW_RANGES,
	type AdminOverviewRange,
	type AdminOverviewSeries,
	DEFAULT_ADMIN_OVERVIEW_RANGE,
} from "@hype/contracts/admin-overview";
import { buttonVariants } from "@hype/ui/components/button";
import { SearchIcon, ServerIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ActivityPanel } from "@/components/admin/activity-panel";
import { PanelTitle, StaffPage } from "@/components/admin/kit/surface";
import { ActionsChart } from "@/components/admin/overview/actions-chart";
import { KpiCards } from "@/components/admin/overview/kpi-cards";
import { NeedsYou } from "@/components/admin/overview/needs-you";
import { OverviewSkeleton } from "@/components/admin/overview/overview-skeleton";
import { PlayersChart } from "@/components/admin/overview/players-chart";
import { RangeSwitch } from "@/components/admin/overview/range-switch";
import { ServersPanel } from "@/components/admin/overview/servers-panel";
import { TeamWeek } from "@/components/admin/overview/team-week";
import { requireAdminRole } from "@/components/admin/require-role";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Overview" };

const rangeOf = (raw: string | string[] | undefined): AdminOverviewRange =>
	ADMIN_OVERVIEW_RANGES.find((r) => r === raw) ?? DEFAULT_ADMIN_OVERVIEW_RANGE;

/**
 * Staff console home (#1333): what waits on staff, how the network did over
 * the range in the URL (`?range=7d|30d|90d`), then what staff did.
 */
export default async function AdminHomePage({
	searchParams,
}: {
	searchParams: Promise<{ range?: string | string[] }>;
}) {
	const me = await requireAdminRole("mod");
	const range = rangeOf((await searchParams).range);
	// The charts count days on the viewer's clock.
	const timezone = me.timezone ?? undefined;
	const isRoot = hasRole(me.user.role, "root");
	// The server registry is admin only; mods get the public list.
	const serversHref: Route = hasRole(me.user.role, "admin")
		? "/admin/servers"
		: "/servers";
	return (
		<StaffPage
			actions={
				<>
					<RangeSwitch range={range} />
					<Link
						className={buttonVariants({ variant: "secondary" })}
						href="/admin/users"
					>
						<SearchIcon aria-hidden data-icon="inline-start" />
						Find player
					</Link>
					<Link
						className={buttonVariants({ variant: "secondary" })}
						href={serversHref}
					>
						<ServerIcon aria-hidden data-icon="inline-start" />
						Servers
					</Link>
				</>
			}
			description="What needs staff now, and how Titan is doing."
			title="Overview"
		>
			<div className="space-y-4">
				<Suspense fallback={<OverviewSkeleton />} key={range}>
					<Overview
						isRoot={isRoot}
						range={range}
						serversHref={serversHref}
						timezone={timezone}
					/>
				</Suspense>
				<section className="scroll-mt-20 space-y-3" id="activity">
					<PanelTitle
						hint={
							isRoot
								? "Review staff actions and ask for a follow up."
								: "Your logged actions and the follow ups asked of you."
						}
						title="Recent activity"
					/>
					<ActivityPanel isRoot={isRoot} />
				</section>
			</div>
		</StaffPage>
	);
}

async function Overview({
	isRoot,
	range,
	serversHref,
	timezone,
}: {
	isRoot: boolean;
	range: AdminOverviewRange;
	serversHref: Route;
	timezone?: string;
}) {
	const [overview, series] = await Promise.all([
		apiGetForPage<AdminOverview>("/api/admin/overview"),
		apiGetForPage<AdminOverviewSeries>("/api/admin/overview/series", {
			range,
			timezone,
		}),
	]);
	return (
		<div className="space-y-4">
			<NeedsYou
				banAppeals={series.needs.banAppeals}
				followUps={overview.myActionRequired}
				reports={series.needs.reports}
				toReview={isRoot ? overview.pendingReview : null}
			/>
			<KpiCards series={series} />
			<div className="grid gap-4 lg:grid-cols-3">
				<div className="min-w-0 space-y-4 lg:col-span-2">
					<PlayersChart days={series.playersDaily} range={series.range} />
					<ActionsChart days={series.actionsDaily} range={series.range} />
				</div>
				<div className="min-w-0 space-y-4">
					<ServersPanel allHref={serversHref} servers={series.servers} />
					<TeamWeek members={series.teamWeek} />
				</div>
			</div>
		</div>
	);
}
