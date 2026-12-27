"use client";

import type {
	AdminOverviewRange,
	OverviewActionsDay,
} from "@hype/contracts/admin-overview";
import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import {
	type ChartConfig,
	ChartContainer,
	ChartTooltip,
} from "@hype/ui/components/chart";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { FilterChip } from "@/components/site/filter-chip";

import { DayTooltip } from "./chart-bits";
import { GRID, rangeText, shortDay } from "./format";

type Kind = Exclude<keyof OverviewActionsDay, "day">;

/** Stack order, bottom up; colours from the spec (one meaning each). */
const KINDS: Kind[] = ["ban", "mute", "kick", "appeal", "ticket"];

/** The hidden kinds, kept in the address as "ban,kick". */
const DEFAULTS = { hide: "" };

const CONFIG = {
	appeal: { color: "var(--chart-4)", label: "Appeals decided" },
	ban: { color: "var(--chart-2)", label: "Bans" },
	kick: { color: "var(--chart-5)", label: "Kicks" },
	mute: { color: "var(--chart-3)", label: "Mutes" },
	ticket: { color: "var(--chart-1)", label: "Ticket replies" },
} satisfies ChartConfig;

function summaryOf(
	days: OverviewActionsDay[],
	range: AdminOverviewRange,
	shown: Kind[]
) {
	const parts = shown.map((k) => {
		const n = days.reduce((sum, d) => sum + d[k], 0);
		return `${fullNumber(n)} ${CONFIG[k].label.toLowerCase()}`;
	});
	return `Staff actions per day over ${rangeText(range)}: ${parts.join(", ")}.`;
}

/**
 * "Staff actions per day": bans, mutes, kicks, appeals decided and ticket
 * replies stacked per day. The chips under it show or hide a kind.
 */
export function ActionsChart({
	days,
	range,
}: {
	days: OverviewActionsDay[];
	range: AdminOverviewRange;
}) {
	const [address, setAddress] = useUrlFilters(DEFAULTS, IN_PLACE);
	const asked = address.hide.split(",");
	const hidden = new Set(KINDS.filter((k) => asked.includes(k)));
	const totals = Object.fromEntries(
		KINDS.map((k) => [k, days.reduce((sum, d) => sum + d[k], 0)])
	) as Record<Kind, number>;
	const empty = KINDS.every((k) => totals[k] === 0);
	const shown = KINDS.filter((k) => !hidden.has(k));
	const toggle = (k: Kind) =>
		setAddress({
			hide: KINDS.filter((kind) => hidden.has(kind) !== (kind === k)).join(","),
		});
	return (
		<Panel>
			<PanelTitle
				hint="Bans, mutes, kicks, appeals decided and ticket replies"
				title="Staff actions per day"
			/>
			{empty ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No staff actions were logged in this range.
				</p>
			) : (
				<>
					<figure aria-label={summaryOf(days, range, shown)} className="mt-4">
						<ChartContainer
							className="aspect-auto h-[180px] w-full md:h-60"
							config={CONFIG}
						>
							<BarChart
								aria-label="Staff actions. The left and right arrow keys show each day."
								data={days}
								margin={{ bottom: 0, left: 0, right: 0, top: 8 }}
							>
								<CartesianGrid {...GRID} />
								<XAxis
									axisLine={false}
									dataKey="day"
									minTickGap={24}
									tickFormatter={shortDay}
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
								<ChartTooltip content={<DayTooltip />} cursor={false} />
								{KINDS.map((k) => (
									<Bar
										dataKey={k}
										fill={`var(--color-${k})`}
										hide={hidden.has(k)}
										key={k}
										stackId="actions"
									/>
								))}
							</BarChart>
						</ChartContainer>
					</figure>
					<ul className="mt-3 flex flex-wrap gap-2">
						{KINDS.map((k) => (
							<li key={k}>
								<FilterChip
									count={totals[k]}
									onClick={() => toggle(k)}
									pressed={!hidden.has(k)}
								>
									<span
										aria-hidden
										className="size-2 rounded-[2px]"
										style={{ backgroundColor: CONFIG[k].color }}
									/>
									{CONFIG[k].label}
								</FilterChip>
							</li>
						))}
					</ul>
				</>
			)}
		</Panel>
	);
}
