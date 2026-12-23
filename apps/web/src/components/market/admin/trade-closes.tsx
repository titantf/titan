"use client";

// /admin/commerce/trade-closes: where closed Outpost posts sold, by their
// owners' answers, and the posts the site closed itself (#1373). The number
// of weeks lives in the address bar.
import {
	CLOSE_STAT_KEYS,
	CLOSE_STAT_LABELS,
	CLOSE_STATS_DEFAULT_WEEKS,
	SOLD_VIA,
} from "@hype/contracts/trade-close";
import type { CloseStats } from "@hype/contracts/trade-close-schema";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { HandshakeIcon } from "lucide-react";

import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { StaffTime } from "@/components/admin/kit/staff-time";
import {
	EmptyState,
	Panel,
	PanelTitle,
	StatTile,
} from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { formatUtcDate } from "@/lib/utc";

const FILTERS = { weeks: String(CLOSE_STATS_DEFAULT_WEEKS) };

const WEEK_OPTIONS = [4, 12, 26].map((weeks) => ({
	label: `${weeks} weeks`,
	value: String(weeks),
}));

const SOURCE_LABELS = { tf2: "TF2 trade", titan: "Titan trade" } as const;

type Counts = CloseStats["totals"]["all"];

const sum = (counts: Counts, keys: readonly string[]) =>
	keys.reduce((total, key) => total + (counts[key] ?? 0), 0);

const SOLD_KEYS = SOLD_VIA.filter((via) => via !== "not_sold");

const SAMPLE: CloseStats = {
	from: new Date(0).toISOString(),
	other: [],
	totals: { all: { skipped: 10 }, tf2: { skipped: 5 }, titan: { skipped: 5 } },
	weeks: Array.from({ length: CLOSE_STATS_DEFAULT_WEEKS }, (_, i) => ({
		counts: {},
		total: 0,
		week: new Date(i * 604_800_000).toISOString().slice(0, 10),
	})),
};

export function TradeCloses() {
	const [filters, setFilters] = useUrlFilters(FILTERS);
	const weeks = WEEK_OPTIONS.some((option) => option.value === filters.weeks)
		? filters.weeks
		: FILTERS.weeks;
	const query = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () => api.get<CloseStats>("/api/admin/trade-closes", { weeks }),
		queryKey: ["admin", "trade-closes", weeks],
	});
	return (
		<div className="space-y-5">
			<FilterBar>
				<FilterChips
					label="Time range"
					onChange={(value) => setFilters({ weeks: value })}
					options={WEEK_OPTIONS}
					value={weeks}
				/>
			</FilterBar>
			<QueryView
				data={query.data}
				empty={
					<EmptyState
						hint="Counts show up here once players close their posts."
						icon={HandshakeIcon}
						title="No Outpost post closed in these weeks"
					/>
				}
				error={query.error}
				isEmpty={(stats) => sum(stats.totals.all, CLOSE_STAT_KEYS) === 0}
				label="Loading the counts"
				loading={query.isPending}
				onRetry={query.refetch}
				sample={SAMPLE}
			>
				{(stats) => <CloseCounts stats={stats} />}
			</QueryView>
		</div>
	);
}

function CloseCounts({ stats }: { stats: CloseStats }) {
	const { all, tf2, titan } = stats.totals;
	return (
		<div className="space-y-5">
			<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
				<StatTile
					label="Closed"
					value={formatNumberFull(sum(all, CLOSE_STAT_KEYS))}
				/>
				<StatTile
					label="Said it sold"
					value={formatNumberFull(sum(all, SOLD_KEYS))}
				/>
				<StatTile
					label="Closed: items gone"
					value={formatNumberFull(sum(all, ["items_gone"]))}
				/>
				<StatTile
					label="Closed without an answer"
					value={formatNumberFull(sum(all, ["skipped"]))}
				/>
			</div>
			<Panel flush>
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Answer</TableHead>
							<TableHead className="text-right">Total</TableHead>
							<TableHead className="text-right">TF2</TableHead>
							<TableHead className="text-right">Titan</TableHead>
							{stats.weeks.map(({ week }) => (
								<TableHead className="text-right" key={week}>
									{formatUtcDate(week)}
								</TableHead>
							))}
						</TableRow>
					</TableHeader>
					<TableBody>
						{CLOSE_STAT_KEYS.map((key) => (
							<TableRow key={key}>
								<TableCell className="font-medium">
									{CLOSE_STAT_LABELS[key]}
								</TableCell>
								<CountCell strong value={all[key]} />
								<CountCell value={tf2[key]} />
								<CountCell value={titan[key]} />
								{stats.weeks.map(({ counts, week }) => (
									<CountCell key={week} value={counts[key]} />
								))}
							</TableRow>
						))}
					</TableBody>
				</Table>
			</Panel>
			{stats.other.length > 0 ? <OtherAnswers other={stats.other} /> : null}
		</div>
	);
}

function CountCell({
	strong = false,
	value = 0,
}: {
	strong?: boolean;
	value?: number;
}) {
	const tone = strong ? "font-semibold" : "";
	return (
		<TableCell
			className={`text-right tabular-nums ${value === 0 ? "text-muted-foreground" : tone}`}
		>
			{formatNumberFull(value)}
		</TableCell>
	);
}

/** What players wrote after "Other", newest first. */
function OtherAnswers({ other }: { other: CloseStats["other"] }) {
	return (
		<Panel className="space-y-3">
			<PanelTitle hint="The newest 50" title="What they wrote for Other" />
			<ul className="space-y-2">
				{other.map((answer) => (
					<li
						className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm"
						key={`${answer.at}-${answer.source}-${answer.text}`}
					>
						<span className="min-w-0 break-words font-medium">
							{answer.text}
						</span>
						<span className="flex items-baseline gap-3 text-muted-foreground text-xs">
							{SOURCE_LABELS[answer.source]}
							<StaffTime date={answer.at} />
						</span>
					</li>
				))}
			</ul>
		</Panel>
	);
}
