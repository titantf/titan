"use client";

// One mission sent in (titantf/titan#1490): who made it, what the checks say,
// its waves, its file, and which servers can play it, with the decision beside
// it. On a phone everything stands in one column.
import {
	type MissionSubmissionDetail,
	workshopMissionHref,
} from "@hype/contracts/mission-submissions";
import { MISSION_TIER_LABELS } from "@hype/contracts/staff-map-pools";
import { Button } from "@hype/ui/components/button";
import { DownloadIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";

import { Fact } from "@/components/admin/kit/fact";
import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import {
	ReviewAnswer,
	ReviewChanged,
	ReviewFacts,
} from "@/components/admin/workshop-reviews/review-body";
import {
	ReviewLoaded,
	useReview,
} from "@/components/admin/workshop-reviews/review-query";
import { CopyButton } from "@/components/core/copy-button";
import {
	REVIEW_STATUS,
	versionText,
} from "@/components/mvm/mission-review-text";
import { ReviewChecks } from "@/components/mvm/review-checks";
import { PageHeader } from "@/components/site/page-header";
import { RelativeTime } from "@/components/site/relative-time";
import { saveBlob } from "@/lib/file-downloads";
import { countLabel } from "@/lib/format";

import { useSubmission } from "./submission-queries";
import {
	mapState,
	serversByMap,
	waveText,
	waveTotals,
} from "./submission-text";
import { WarningLines } from "./warning-lines";
import { WavePreview } from "./wave-preview";

// The decision's dialogs are a chunk of their own: the page is at its size limit.
const MissionReviewActions = dynamic(
	() => import("./review-actions").then((m) => m.MissionReviewActions),
	{ loading: () => <div aria-busy="true" className="h-31" /> }
);

type DetailProps = Readonly<{ detail: MissionSubmissionDetail }>;

function FactsPanel({ detail }: DetailProps) {
	const { decidedAt, decidedBy, maker } = detail;
	const version = versionText(detail);
	return (
		<Panel className="grid gap-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<Person
					avatar={maker.avatar}
					id={maker.id}
					name={maker.name}
					steamId={maker.steamId}
					sub="Made this mission"
				/>
				<Button
					nativeButton={false}
					render={<Link href={workshopMissionHref(detail.id) as Route} />}
					size="sm"
					variant="outline"
				>
					Open Workshop page
				</Button>
			</div>
			<dl className="grid gap-3 text-sm">
				<Fact label="Map">
					{detail.map}
					{detail.mapKnown ? null : " (not in our map list)"}
				</Fact>
				<Fact label="Difficulty">{MISSION_TIER_LABELS[detail.tier]}</Fact>
				<Fact label="Sent in">
					<RelativeTime date={detail.submittedAt} withTitle />
				</Fact>
				{version ? <Fact label="Version">{version}</Fact> : null}
				{decidedAt ? (
					<Fact label="Decided">
						<RelativeTime date={decidedAt} withTitle />
						{decidedBy ? ` by ${decidedBy.name}` : null}
					</Fact>
				) : null}
				{detail.reason ? (
					<Fact label="Staff wrote" long>
						<span className="whitespace-pre-line">{detail.reason}</span>
					</Fact>
				) : null}
				<Fact label="Players may copy it">
					{detail.allowCopy ? "Yes" : "No"}
				</Fact>
			</dl>
		</Panel>
	);
}

function FilePanel({ detail }: DetailProps) {
	const name = `${detail.missionName}.pop`;
	return (
		<Panel>
			<PanelTitle
				actions={
					<>
						<CopyButton
							label="Copy the mission file"
							value={detail.popfile}
							variant="outline"
						/>
						<Button
							onClick={() =>
								saveBlob(
									new Blob([detail.popfile], { type: "text/plain" }),
									name
								)
							}
							size="sm"
							variant="outline"
						>
							<DownloadIcon aria-hidden />
							Download
						</Button>
					</>
				}
				hint={<span className="wrap-anywhere">{name}</span>}
				title="Mission file"
			/>
			<pre className="mt-4 max-h-80 overflow-auto rounded-lg bg-muted/50 p-3 text-xs">
				{detail.popfile}
			</pre>
		</Panel>
	);
}

function ServersPanel({ detail }: DetailProps) {
	const servers = serversByMap(detail.servers);
	const withMap = servers.filter((server) => server.hasMap).length;
	return (
		<Panel>
			<PanelTitle
				hint={`${countLabel(withMap, "server")} with ${detail.map} in the map pool`}
				title="Servers"
			/>
			{servers.length > 0 ? (
				<ul className="mt-4 grid max-h-96 gap-3 overflow-y-auto text-sm">
					{servers.map((server) => {
						const { label, tone } = mapState(server.hasMap);
						return (
							<li className="grid gap-1.5" key={server.id}>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<span className="wrap-anywhere min-w-0">{server.name}</span>
									<StatusPill tone={tone}>{label}</StatusPill>
								</div>
								<WarningLines lines={server.warnings.map(({ text }) => text)} />
							</li>
						);
					})}
				</ul>
			) : (
				<p className="mt-4 text-muted-foreground text-sm">
					There are no servers yet.
				</p>
			)}
		</Panel>
	);
}

function TestsPanel({ detail }: DetailProps) {
	const names = new Map(detail.servers.map(({ id, name }) => [id, name]));
	return (
		<Panel>
			<PanelTitle
				hint="It stays in the pool of these servers until staff switch it off."
				title="Tested on"
			/>
			<ul className="mt-4 grid gap-2 text-sm">
				{detail.tests.map(({ at, serverId }) => (
					<li
						className="flex flex-wrap justify-between gap-x-3"
						key={`${serverId}-${at}`}
					>
						<span className="wrap-anywhere min-w-0">
							{names.get(serverId) ?? "A server that is gone"}
						</span>
						<RelativeTime
							className="text-muted-foreground"
							date={at}
							withTitle
						/>
					</li>
				))}
			</ul>
		</Panel>
	);
}

/** Everything staff read before they decide. */
export function SubmissionFacts({ detail }: DetailProps) {
	const { checks, waveList } = detail;
	return (
		<div className="grid min-w-0 gap-5">
			<FactsPanel detail={detail} />
			<Panel className="grid gap-4">
				<PanelTitle title="Checks" />
				{checks.length > 0 ? (
					<ReviewChecks checks={checks} />
				) : (
					<p className="text-muted-foreground text-sm">
						The checks found nothing wrong.
					</p>
				)}
			</Panel>
			<Panel className="grid gap-4">
				<PanelTitle
					hint={waveText(waveTotals(waveList))}
					title={countLabel(waveList.length, "wave")}
				/>
				<WavePreview detail={detail} />
			</Panel>
			<FilePanel detail={detail} />
		</div>
	);
}

/** The staff vote on it, and what else staff can do with it. */
function DecisionPanel({
	detail: { id, staffReviewId },
	onChanged,
}: DetailProps & { onChanged: () => void }) {
	const review = useReview(staffReviewId);
	return (
		<Panel className="grid gap-4">
			<PanelTitle title="Decision" />
			{staffReviewId ? (
				<ReviewLoaded query={review}>
					{(vote) => (
						<>
							<ReviewChanged review={vote} />
							<ReviewFacts review={vote} />
							<ReviewAnswer review={vote} votesOpen />
						</>
					)}
				</ReviewLoaded>
			) : null}
			<MissionReviewActions
				onChanged={onChanged}
				submissionId={id}
				voteHere={staffReviewId !== null}
			/>
		</Panel>
	);
}

export function SubmissionDetail({
	initial,
}: {
	initial: MissionSubmissionDetail;
}) {
	const query = useSubmission(initial.id, initial);
	const detail = query.data ?? initial;
	const { label, tone } = REVIEW_STATUS[detail.result];
	return (
		<>
			<PageHeader
				badge={
					<span className="flex flex-wrap gap-2">
						<StatusPill tone={tone}>{label}</StatusPill>
						{detail.needsRafmod ? (
							<StatusPill tone="accent">Needs rafmod</StatusPill>
						) : null}
					</span>
				}
				description={detail.name === detail.title ? undefined : detail.name}
				title={detail.title}
			/>
			<div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
				<SubmissionFacts detail={detail} />
				<div className="grid min-w-0 gap-5">
					<DecisionPanel detail={detail} onChanged={() => query.refetch()} />
					<ServersPanel detail={detail} />
					{detail.tests.length > 0 ? <TestsPanel detail={detail} /> : null}
				</div>
			</div>
		</>
	);
}
