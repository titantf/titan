"use client";

import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Num } from "@/components/core/num";
import { QueryView } from "@/components/site/query-state";
import { SAMPLE_ANALYSIS } from "@/components/social/social-samples";
import type {
	AnalysisBucket,
	AnalysisRange,
	ProfileAnalysis,
} from "@/components/social/types";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";

const RANGES: { label: string; value: AnalysisRange }[] = [
	{ label: "24 hours", value: "day" },
	{ label: "7 days", value: "week" },
	{ label: "Month", value: "month" },
	{ label: "All time", value: "all" },
];

const hours = (seconds: number) => Math.round((seconds / 3600) * 10) / 10;

/** Nothing played in the window and no servers or team time at all. */
const nothingRecorded = (data: ProfileAnalysis) =>
	data.buckets.every((b) => b.sessions === 0 && b.seconds === 0) &&
	data.servers.length === 0 &&
	!data.playtime;

/** Short axis label: "14:00" → "14", "2026-10-21" → "21", "Monday" → "Mon". */
const shortLabel = (label: string) => {
	if (label.endsWith(":00")) {
		return label.slice(0, 2);
	}
	if (label.length === 10) {
		return label.slice(8);
	}
	return label.slice(0, 3);
};

/** Accessible CSS bar chart (one series). */
function Bars({
	buckets,
	value,
	format,
}: {
	buckets: AnalysisBucket[];
	value: (b: AnalysisBucket) => number;
	format: (n: number) => string;
}) {
	const max = Math.max(1, ...buckets.map(value));
	return (
		<ul className="flex h-36 items-end gap-1">
			{buckets.map((b) => {
				const v = value(b);
				return (
					<li
						className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
						key={b.label}
						title={`${b.label}: ${format(v)}`}
					>
						<span className="sr-only">
							{b.label}: {format(v)}
						</span>
						<div
							aria-hidden
							className="w-full rounded-sm bg-foreground/80"
							style={{ height: `${(v / max) * 100}%`, minHeight: v ? 2 : 0 }}
						/>
						<span
							aria-hidden
							className="font-mono text-[10px] text-muted-foreground"
						>
							{shortLabel(b.label)}
						</span>
					</li>
				);
			})}
		</ul>
	);
}

function TeamSplit({ playtime }: { playtime: ProfileAnalysis["playtime"] }) {
	if (!playtime || playtime.total === 0) {
		return (
			<p className="text-muted-foreground text-sm">No tracked playtime yet.</p>
		);
	}
	const rows = [
		{ label: "BLU", seconds: playtime.blu },
		{ label: "RED", seconds: playtime.red },
		{ label: "Spectator", seconds: playtime.spectator },
	];
	return (
		<div className="space-y-2">
			<p className="font-mono font-semibold text-2xl tabular-nums">
				<Num value={hours(playtime.total)} /> h
			</p>
			{rows.map((r) => (
				<div className="space-y-1" key={r.label}>
					<div className="flex justify-between text-xs">
						<span>{r.label}</span>
						<span className="font-mono tabular-nums">
							<Num value={hours(r.seconds)} /> h
						</span>
					</div>
					<div className="h-1.5 rounded-full bg-muted">
						<div
							className="h-full rounded-full bg-foreground/80"
							style={{ width: `${(r.seconds / playtime.total) * 100}%` }}
						/>
					</div>
				</div>
			))}
		</div>
	);
}

/** profiles.php Analysis tab: sessions + hours by time window, favourite servers, team split. */
export function ProfileAnalysisTab({ steamId }: { steamId: string }) {
	const [range, setRange] = useState<AnalysisRange>("week");
	const timezone = useViewerZone();
	const analysis = useQuery({
		queryFn: () =>
			api.get<ProfileAnalysis>(`/api/social/profiles/${steamId}/analysis`, {
				range,
				timezone,
			}),
		queryKey: ["social", "profile-analysis", steamId, range, timezone],
	});
	return (
		<div className="space-y-3">
			<ToggleGroup
				onValueChange={(value) => {
					const next = value[0] as AnalysisRange | undefined;
					if (next) {
						setRange(next);
					}
				}}
				size="sm"
				value={[range]}
				variant="outline"
			>
				{RANGES.map((r) => (
					<ToggleGroupItem key={r.value} value={r.value}>
						{r.label}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<QueryView
				data={analysis.data}
				empty={
					<Empty className="border border-dashed">
						<EmptyHeader>
							<EmptyTitle>No sessions recorded</EmptyTitle>
							<EmptyDescription>
								This player has not played on our servers in this period.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				error={analysis.error}
				errorTitle="Couldn't load the analysis"
				isEmpty={nothingRecorded}
				label="Loading the analysis"
				loading={analysis.isPending}
				onRetry={() => analysis.refetch()}
				sample={SAMPLE_ANALYSIS}
			>
				{(data) => (
					<div className="grid gap-3 md:grid-cols-2">
						<Card size="sm">
							<CardHeader>
								<CardTitle>Sessions</CardTitle>
								<CardDescription>Server connects</CardDescription>
							</CardHeader>
							<CardContent>
								<Bars
									buckets={data.buckets}
									format={(n) => `${formatNumber(n)} sessions`}
									value={(b) => b.sessions}
								/>
							</CardContent>
						</Card>
						<Card size="sm">
							<CardHeader>
								<CardTitle>Playtime</CardTitle>
								<CardDescription>Hours played</CardDescription>
							</CardHeader>
							<CardContent>
								<Bars
									buckets={data.buckets}
									format={(n) => `${formatNumber(n)} h`}
									value={(b) => hours(b.seconds)}
								/>
							</CardContent>
						</Card>
						<Card size="sm">
							<CardHeader>
								<CardTitle>Favourite servers</CardTitle>
								<CardDescription>All time</CardDescription>
							</CardHeader>
							<CardContent>
								{data.servers.length === 0 ? (
									<p className="text-muted-foreground text-sm">
										No servers yet.
									</p>
								) : (
									<ul className="divide-y text-sm">
										{data.servers.map((s) => (
											<li
												className="flex items-center justify-between gap-3 py-1.5"
												key={s.ip || s.server}
											>
												<span className="truncate">{s.server}</span>
												<span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
													<Num value={s.sessions} /> ·{" "}
													<Num value={hours(s.seconds)} /> h
												</span>
											</li>
										))}
									</ul>
								)}
							</CardContent>
						</Card>
						<Card size="sm">
							<CardHeader>
								<CardTitle>Hours played</CardTitle>
								<CardDescription>By team</CardDescription>
							</CardHeader>
							<CardContent>
								<TeamSplit playtime={data.playtime} />
							</CardContent>
						</Card>
					</div>
				)}
			</QueryView>
		</div>
	);
}
