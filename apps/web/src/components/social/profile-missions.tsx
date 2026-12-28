// The MvM records section of the profile's Statistics tab (#1443): the
// player's best time on each mission, their records first, and on request their
// runs that do not count (#1831). Nothing renders for a player without a run.
import type {
	PlayerInvalidRun,
	PlayerMissionTime,
	PlayerMissionTimes,
} from "@hype/contracts/mission-times";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { ViewerDate } from "@/components/core/viewer-date";
import { prettyMap } from "@/components/servers/rotation-model";
import {
	MISSION_TIMES_PATH,
	missionTime,
	missionTimesHref,
	modsText,
	teamLabel,
	versionText,
} from "@/components/stats/mission-times";
import { RunInvalid } from "@/components/stats/run-invalid";
import { mvmBookHref } from "@/config/collection-views";
import { countLabel } from "@/lib/format";

import { ProfileInvalidRuns } from "./profile-invalid-runs";
import { ProfileTabLink } from "./profile-tab-link";

function TimeRow({ time }: { time: PlayerInvalidRun | PlayerMissionTime }) {
	const { completedAt, exact, extended, id, map, name, seconds } = time;
	const { teamSize, x1000 } = time;
	const invalid = "invalid" in time ? time.invalid : undefined;
	const stars = "stars" in time ? time.stars : undefined;
	const facts = [
		prettyMap(map),
		x1000 ? "x1000" : null,
		modsText(time),
		versionText(time, x1000),
		extended ? "Extended upgrades" : null,
		teamSize === undefined ? null : teamLabel(teamSize),
		stars === undefined ? null : countLabel(stars, "star"),
	].filter(Boolean);
	return (
		<li>
			<Link
				className="flex items-center justify-between gap-4 rounded-md bg-tint px-3 py-2 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
				href={missionTimesHref(id, {
					extended,
					invalid: invalid !== undefined,
					x1000,
				})}
				prefetch={false}
			>
				<span className="min-w-0">
					<span className="block truncate font-medium">{name}</span>
					<span className="block text-muted-foreground text-xs">
						{facts.join(", ")}, <ViewerDate at={completedAt} />
					</span>
					{invalid ? <RunInvalid className="mt-1" invalid={invalid} /> : null}
				</span>
				<span className="shrink-0 text-right">
					<span
						className={cn(
							"block font-semibold tabular-nums",
							invalid && "text-muted-foreground"
						)}
					>
						{missionTime(seconds, exact)}
					</span>
					{"record" in time && time.record ? (
						<span className="block text-brand-text text-xs">Record</span>
					) : null}
				</span>
			</Link>
		</li>
	);
}

/** A link beside the title of a card of records. */
export const HEAD_LINK =
	"rounded-sm text-muted-foreground text-xs underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** The MvM records section, or nothing without a run. */
export function ProfileMissions({
	data,
	steamId,
}: {
	data: PlayerMissionTimes | null;
	steamId: string;
}) {
	if (!data || data.items.length + data.invalid.length === 0) {
		return null;
	}
	const { invalid, items, total } = data;
	return (
		<Card size="sm">
			<CardHeader className="flex items-center justify-between gap-4">
				<CardTitle>MvM records</CardTitle>
				<nav
					aria-label="MvM records"
					className="flex flex-wrap gap-x-3 gap-y-1"
				>
					<Link className={HEAD_LINK} href={mvmBookHref(steamId) as Route}>
						MvM Book
					</Link>
					<Link className={HEAD_LINK} href={MISSION_TIMES_PATH}>
						All missions
					</Link>
				</nav>
			</CardHeader>
			<CardContent>
				{items.length > 0 ? (
					<ul className="space-y-2">
						{items.map((time) => (
							<TimeRow
								key={`${time.id}:${time.x1000}:${time.extended}`}
								time={time}
							/>
						))}
					</ul>
				) : (
					<p className="text-muted-foreground text-sm">No ranked time yet.</p>
				)}
				{total > items.length ? (
					<p className="mt-2 flex flex-wrap items-center gap-x-3 text-muted-foreground text-xs">
						{items.length} of {countLabel(total, "mission time")}
						<ProfileTabLink
							className="inline-flex items-center rounded-sm underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11"
							jump
							steamId={steamId}
							tab="runs"
						>
							See every run
						</ProfileTabLink>
					</p>
				) : null}
				{invalid.length > 0 ? (
					<ProfileInvalidRuns>
						<ul className="space-y-2">
							{invalid.map((run) => (
								<TimeRow key={run.runId} time={run} />
							))}
						</ul>
					</ProfileInvalidRuns>
				) : null}
			</CardContent>
		</Card>
	);
}
