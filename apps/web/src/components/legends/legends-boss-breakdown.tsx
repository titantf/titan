"use client";

import {
	LEGEND_CLASS_LABEL,
	LEGEND_CLASSES,
	type LegendClass,
} from "@hype/contracts/legends-hunt";
import type { LegendBossStats } from "@hype/contracts/legends-stats";

import { Num } from "@/components/core/num";
import { LineChart } from "@/components/servers/sparkline-chart";
import { useViewerZone } from "@/hooks/use-viewer-zone";

import { allUnknown } from "./legends-boss-url";

/** Rows shown per breakdown (the API sends up to 50, by damage). */
const BREAKDOWN_ROWS = 8;

type Row = LegendBossStats["byClass"][number];

const BREAKDOWNS: readonly {
	key: "byClass" | "byWeapon" | "byServer" | "byTeam" | "byMode" | "byMap";
	title: string;
}[] = [
	{ key: "byClass", title: "Class" },
	{ key: "byWeapon", title: "Weapon" },
	{ key: "byServer", title: "Server" },
	{ key: "byTeam", title: "Team" },
	{ key: "byMode", title: "Mode" },
	{ key: "byMap", title: "Map" },
];

function isClass(value: string | null): value is LegendClass {
	return LEGEND_CLASSES.some((c) => c === value);
}

function rowLabel(kind: string, row: Row): string {
	if (kind === "byClass" && isClass(row.key)) {
		return LEGEND_CLASS_LABEL[row.key];
	}
	return row.label;
}

function Breakdown({
	kind,
	rows,
	title,
}: {
	kind: string;
	rows: readonly Row[];
	title: string;
}) {
	return (
		<section className="rotl-boss-split">
			<h5>{title}</h5>
			<ul>
				{rows.slice(0, BREAKDOWN_ROWS).map((row) => (
					<li key={row.key ?? "unknown"}>
						<span className="rotl-boss-split-label">{rowLabel(kind, row)}</span>
						<span className="rotl-boss-split-value">
							<Num value={row.damage} />
						</span>
						<span aria-hidden="true" className="rotl-boss-split-bar">
							<span
								className="rotl-boss-split-fill"
								style={{ width: `${Math.max(1, row.share * 100)}%` }}
							/>
						</span>
						<span className="rotl-boss-split-meta">
							{Math.round(row.share * 1000) / 10}% ·{" "}
							{row.players === 1 ? "1 player" : `${row.players} players`}
						</span>
					</li>
				))}
			</ul>
		</section>
	);
}

/**
 * Damage on the legend by class, weapon, server, team, mode and map. A
 * breakdown with no rows, or only the "not known" row (the game did not say),
 * is left out rather than drawn as one useless bar.
 */
export function BossBreakdowns({ stats }: { stats: LegendBossStats }) {
	const shown = BREAKDOWNS.filter(
		(b) => stats[b.key].length > 0 && !allUnknown(stats[b.key])
	);
	if (shown.length === 0) {
		return (
			<p className="rotl-board-empty">
				The servers have not said where this damage came from yet.
			</p>
		);
	}
	return (
		<div className="rotl-boss-splits">
			{shown.map((b) => (
				<Breakdown
					key={b.key}
					kind={b.key}
					rows={stats[b.key]}
					title={b.title}
				/>
			))}
		</div>
	);
}

/** The hour or day of a point, on the clock of `zone`. */
export function pointLabel(at: string, unit: string, zone: string): string {
	const date = new Date(at);
	if (Number.isNaN(date.getTime())) {
		return "";
	}
	return date.toLocaleString(undefined, {
		day: "numeric",
		month: "short",
		timeZone: zone,
		...(unit === "day" ? {} : { hour: "2-digit", minute: "2-digit" }),
	});
}

/** Damage on the legend per hour (the API's timeline). */
export function BossTimeline({ stats }: { stats: LegendBossStats }) {
	const { points, unit } = stats.timeline;
	const zone = useViewerZone();
	return (
		<figure className="rotl-boss-chart">
			<figcaption>Damage per {unit}</figcaption>
			<LineChart
				height={180}
				points={points.map((p) => ({
					label: pointLabel(p.at, unit, zone),
					value: p.damage,
				}))}
				unit="damage"
			/>
		</figure>
	);
}
