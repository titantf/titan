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
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Num } from "@/components/core/num";
import { TEAM_FILL } from "@/components/map-db/detail/team";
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

/** With more bars than this, a number over each would run into the next. */
const FEW_BARS = 12;

/**
 * Accessible CSS bar chart (one series). A phone has no hover, so the numbers
 * stand over the bars: over each one, or only over the highest of many.
 */
function Bars({
	buckets,
	value,
	format,
}: {
	buckets: AnalysisBucket[];
	value: (b: AnalysisBucket) => number;
	format: (n: number) => string;
}) {
	const values = buckets.map(value);
	const max = Math.max(1, ...values);
	const many = buckets.length > FEW_BARS;
	const highest = values.indexOf(Math.max(...values));
	return (
		<ul className="flex h-40 items-end gap-1">
			{buckets.map((b, i) => {
				const v = value(b);
				const numbered = v > 0 && (!many || i === highest);
				return (
					<li
						className="flex h-full min-w-0 flex-1 flex-col items-center gap-1"
						key={b.label}
						title={`${b.label}: ${format(v)}`}
					>
						<span className="sr-only">
							{b.label}: {format(v)}
						</span>
						{/* The room at the top is for the number over a full bar. */}
						<div
							aria-hidden
							className="flex min-h-0 w-full flex-1 items-end pt-5"
						>
							<div
								className="relative w-full rounded-sm bg-brand"
								style={{ height: `${(v / max) * 100}%`, minHeight: v ? 2 : 0 }}
							>
								{numbered ? (
									<span className="absolute bottom-full left-1/2 -translate-x-1/2 whitespace-nowrap pb-0.5 text-[11px] tabular-nums">
										{formatNumber(v)}
									</span>
								) : null}
							</div>
						</div>
						<span
							aria-hidden
							className={cn(
								"font-mono text-[10px] text-muted-foreground",
								many && i % 2 === 1 && "invisible"
							)}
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
		{ fill: TEAM_FILL.blu, label: "BLU", seconds: playtime.blu },
		{ fill: TEAM_FILL.red, label: "RED", seconds: playtime.red },
		{
			fill: "var(--muted-foreground)",
			label: "Spectator",
			seconds: playtime.spectator,
		},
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
							className="h-full rounded-full"
							style={{
								background: r.fill,
								width: `${(r.seconds / playtime.total) * 100}%`,
							}}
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
					<Empty className="bg-card">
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
													<Num value={s.sessions} />{" "}
													{s.sessions === 1 ? "session" : "sessions"} ·{" "}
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
