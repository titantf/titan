"use client";

// The Mission Maker part of a mission's Workshop page (titantf/titan#1531):
// its waves, the servers that play it and what the checks said. A chunk of its
// own, so the other submissions do not load it.
import {
	type MissionWaveSummary,
	missionMakerHref,
} from "@hype/contracts/mission-submissions";
import { MISSION_TIER_LABELS } from "@hype/contracts/staff-map-pools";
import { buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { CopyPlusIcon, PencilIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import {
	waveText,
	waveTotals,
} from "@/components/admin/mission-submissions/submission-text";
import { versionText } from "@/components/mvm/mission-review-text";
import { ReviewChecks } from "@/components/mvm/review-checks";
import { SIDE_TITLE } from "@/components/site/section-title";
import { countLabel } from "@/lib/format";

import type { ReviewResult, WorkshopMissionView } from "./types";

/* Accept, test, changes and decline: only staff load them. */
const MissionReviewActions = dynamic(
	() =>
		import("@/components/admin/mission-submissions/review-actions").then(
			(m) => m.MissionReviewActions
		),
	{ loading: () => <Skeleton className="h-9 rounded-lg" /> }
);

function Waves({
	credits,
	waves,
}: {
	credits: number;
	waves: readonly MissionWaveSummary[];
}) {
	return (
		<section className="space-y-3">
			<div className="space-y-1">
				<h2 className={SIDE_TITLE}>{countLabel(waves.length, "wave")}</h2>
				<p className="text-muted-foreground text-sm">
					{waveText({ ...waveTotals(waves), credits })} in all.
				</p>
			</div>
			<ol className="grid gap-2 sm:grid-cols-2">
				{waves.map((wave, at) => (
					<li
						className="grid content-start gap-1 rounded-xl bg-card p-3 text-sm"
						// biome-ignore lint/suspicious/noArrayIndexKey: a wave is its number
						key={at}
					>
						<p className="font-medium">Wave {at + 1}</p>
						<p className="text-muted-foreground text-xs">{waveText(wave)}</p>
					</li>
				))}
			</ol>
		</section>
	);
}

/** Where to play it; nothing is said before staff accepted a version. */
function Servers({ servers }: { servers: WorkshopMissionView["servers"] }) {
	return (
		<section className="space-y-3">
			<h2 className={SIDE_TITLE}>Play it on</h2>
			{servers.length > 0 ? (
				<ul className="flex flex-wrap gap-2">
					{servers.map(({ id, name }) => (
						<li className="min-w-0" key={id}>
							<Link
								className="block truncate rounded-lg bg-card px-3 py-2 text-sm hover:bg-tint-strong"
								href={`/servers/${id}` as Route}
							>
								{name}
							</Link>
						</li>
					))}
				</ul>
			) : (
				<p className="text-muted-foreground text-sm">
					No server has this mission on right now.
				</p>
			)}
		</section>
	);
}

/** The main column: waves, servers, and the checks for maker and staff. */
export function MissionSections({ mission }: { mission: WorkshopMissionView }) {
	return (
		<>
			<Waves credits={mission.credits} waves={mission.waveList} />
			{mission.approvedVersion ? <Servers servers={mission.servers} /> : null}
			{mission.checks.length > 0 ? (
				<section className="space-y-3">
					<div className="space-y-1">
						<h2 className={SIDE_TITLE}>Checks</h2>
						<p className="text-muted-foreground text-sm">
							Only its maker and staff see this.
						</p>
					</div>
					<ReviewChecks checks={mission.checks} />
				</section>
			) : null}
		</>
	);
}

/**
 * The review of staff. It stays after a decision, when `canReview` is false,
 * because it then says where the mission was saved.
 */
function Review({
	canReview,
	id,
	onChanged,
}: {
	canReview: boolean;
	id: string;
	onChanged: () => void;
}) {
	const [decided, setDecided] = useState(false);
	if (!(canReview || decided)) {
		return null;
	}
	return (
		<section className="space-y-3 rounded-2xl bg-card p-4">
			<h2 className={SIDE_TITLE}>Review</h2>
			<MissionReviewActions
				onChanged={() => {
					setDecided(true);
					onChanged();
				}}
				submissionId={id}
			/>
		</section>
	);
}

/** The side column: what it is, opening it in the Mission Maker, review. */
export function MissionAside({
	id,
	mission,
	onChanged,
	own,
	result,
}: {
	/** The Workshop id. */
	id: string;
	mission: WorkshopMissionView;
	onChanged: () => void;
	/** The viewer made it. */
	own: boolean;
	result: ReviewResult;
}) {
	const version = versionText({ ...mission, result });
	return (
		<>
			<Review canReview={mission.canReview} id={id} onChanged={onChanged} />
			<div className="space-y-4 rounded-2xl bg-card p-4">
				<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
					<dt className="text-muted-foreground">Map</dt>
					<dd className="wrap-anywhere">{mission.map}</dd>
					<dt className="text-muted-foreground">Difficulty</dt>
					<dd>{MISSION_TIER_LABELS[mission.tier]}</dd>
					<dt className="text-muted-foreground">Waves</dt>
					<dd className="tabular-nums">{mission.waveList.length}</dd>
					<dt className="text-muted-foreground">Rafmod</dt>
					<dd>{mission.needsRafmod ? "Needed" : "Not needed"}</dd>
					<dt className="text-muted-foreground">Copies</dt>
					<dd>{mission.allowCopy ? "Allowed" : "Not allowed"}</dd>
				</dl>
				{version ? <p className="text-sm">{version}</p> : null}
				{own && mission.slug ? (
					<Link
						className={cn(buttonVariants({ variant: "outline" }), "w-full")}
						href={missionMakerHref(mission.slug) as Route}
					>
						<PencilIcon />
						Open in the Mission Maker
					</Link>
				) : null}
				{mission.allowCopy && !own ? (
					<div className="grid gap-2">
						<Link
							className={cn(
								buttonVariants(),
								"h-auto min-h-9 w-full whitespace-normal py-2 text-center"
							)}
							href={`/studio/missions?copy=${id}` as Route}
						>
							<CopyPlusIcon />
							Open a copy in the Mission Maker
						</Link>
						<p className="text-muted-foreground text-xs">
							The copy is yours to change. This one stays as it is.
						</p>
					</div>
				) : null}
			</div>
		</>
	);
}
