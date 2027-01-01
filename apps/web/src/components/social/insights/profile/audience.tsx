"use client";

// Who saw the player and how they came (#924): followers or not, countries,
// hours on the reader's own clock, places, and clicks on profile links.
import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import {
	PROFILE_VIEWS_SINCE,
	type ProfileInsights,
	type ProfileViewSource,
} from "@hype/contracts/profile-insights";
import {
	ChartContainer,
	ChartTooltip,
	ChartTooltipContent,
} from "@hype/ui/components/chart";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { GRID, longDay } from "@/components/admin/overview/format";
import { Num } from "@/components/core/num";
import { useViewerZone } from "@/hooks/use-viewer-zone";

import { hoursIn } from "./insight-days";
import { countryRows, ShareList } from "./share-list";

const SOURCE_LABEL: Record<ProfileViewSource, string> = {
	discord: "Discord",
	feed: "Feed",
	game: "In the game",
	guild: "Guild pages",
	launcher: "Launcher",
	other: "Other pages, or not known",
	outside: "Other websites",
	profile: "Profiles",
	search: "Search",
};

const LINK_LABEL: Record<string, string> = {
	custom: "Profile address",
	github: "GitHub",
	steam: "Steam profile",
};

/** The day these numbers start, when the range reaches further back. */
export function CountedSince({ from }: { from: string }) {
	return from < PROFILE_VIEWS_SINCE ? (
		<p className="mt-3 text-muted-foreground text-xs">
			Counted since {longDay(PROFILE_VIEWS_SINCE)}.
		</p>
	) : null;
}

function Split({ followers, others }: { followers: number; others: number }) {
	const total = followers + others;
	const width = (n: number) => ({ width: `${(n / total) * 100}%` });
	return (
		<div className="space-y-3">
			<div
				aria-hidden
				className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"
			>
				<div className="bg-chart-1" style={width(followers)} />
				<div className="bg-chart-3" style={width(others)} />
			</div>
			<dl className="grid grid-cols-2 gap-3">
				<div>
					<dt className="flex items-center gap-1.5 text-muted-foreground text-sm">
						<span aria-hidden className="size-2 rounded-[2px] bg-chart-1" />
						Followers
					</dt>
					<dd className="font-semibold text-xl tabular-nums">
						<Num value={followers} />
					</dd>
				</div>
				<div>
					<dt className="flex items-center gap-1.5 text-muted-foreground text-sm">
						<span aria-hidden className="size-2 rounded-[2px] bg-chart-3" />
						Not following
					</dt>
					<dd className="font-semibold text-xl tabular-nums">
						<Num value={others} />
					</dd>
				</div>
			</dl>
		</div>
	);
}

const HOUR = new Intl.DateTimeFormat("en", {
	hour: "numeric",
	timeZone: "UTC",
});
const hourLabel = (hour: number) => HOUR.format(new Date(hour * 3_600_000));

const HOURS_CONFIG = { n: { color: "var(--chart-1)", label: "Views" } };

function ActiveTimes({ hours }: { hours: number[] }) {
	// Shown after the numbers arrived, so always on the reader's own clock.
	const zone = useViewerZone();
	const local = hoursIn(zone, hours);
	const top = Math.max(...local);
	if (top === 0) {
		return (
			<p className="text-muted-foreground text-sm">No views in this range.</p>
		);
	}
	const busiest = hourLabel(local.indexOf(top));
	return (
		<figure
			aria-label={`Views by hour of the day. Most at ${busiest}: ${fullNumber(top)}.`}
			className="space-y-2"
		>
			<ChartContainer
				className="aspect-auto h-[160px] w-full"
				config={HOURS_CONFIG}
			>
				<BarChart
					aria-label="Views by hour of the day. The left and right arrow keys show each hour."
					data={local.map((n, hour) => ({ hour: hourLabel(hour), n }))}
					margin={{ bottom: 0, left: 0, right: 0, top: 8 }}
				>
					<CartesianGrid {...GRID} />
					<XAxis
						axisLine={false}
						dataKey="hour"
						minTickGap={20}
						tickLine={false}
						tickMargin={8}
					/>
					<YAxis
						allowDecimals={false}
						axisLine={false}
						tickCount={3}
						tickFormatter={compactNumber}
						tickLine={false}
						width={36}
					/>
					<ChartTooltip
						content={<ChartTooltipContent className="border-0" />}
						cursor={false}
					/>
					<Bar dataKey="n" fill="var(--color-n)" radius={2} />
				</BarChart>
			</ChartContainer>
			<figcaption className="text-muted-foreground text-xs">
				Busiest at {busiest}, on your clock.
			</figcaption>
		</figure>
	);
}

/** The panels about viewers, and the clicks on profile links. */
export function AudiencePanels({ data }: { data: ProfileInsights }) {
	const { countries, followers, hours, others, sources } = data.viewers;
	return (
		<>
			<Panel>
				<PanelTitle
					actions={
						<span className="font-semibold text-xl tabular-nums">
							<Num value={followers + others} />
						</span>
					}
					className="mb-4"
					hint="Each person counts once a day. You never see who."
					title="Viewers"
				/>
				{followers + others > 0 ? (
					<Split followers={followers} others={others} />
				) : (
					<p className="text-muted-foreground text-sm">
						No viewers in this range.
					</p>
				)}
			</Panel>
			<div className="grid @2xl:grid-cols-2 gap-4">
				<Panel>
					<PanelTitle className="mb-4" title="Where views came from" />
					<ShareList
						empty="No views with a known place in this range."
						rows={sources.map(({ n, source }) => ({
							key: source,
							label: SOURCE_LABEL[source],
							n,
						}))}
					/>
					<CountedSince from={data.from} />
				</Panel>
				<Panel>
					<PanelTitle className="mb-4" title="Viewers' countries" />
					<ShareList
						empty="No viewers with a known country in this range."
						rows={countryRows(countries)}
					/>
					<CountedSince from={data.from} />
				</Panel>
				<Panel>
					<PanelTitle className="mb-4" title="Most active times" />
					<ActiveTimes hours={hours} />
				</Panel>
				<Panel>
					<PanelTitle className="mb-4" title="Profile link clicks" />
					<ShareList
						empty="No clicks on your profile's links in this range."
						rows={data.links.map(({ link, n }) => ({
							key: link,
							label: (
								<span className="truncate" title={link}>
									{LINK_LABEL[link] ?? link}
								</span>
							),
							n,
						}))}
					/>
					<CountedSince from={data.from} />
				</Panel>
			</div>
		</>
	);
}
