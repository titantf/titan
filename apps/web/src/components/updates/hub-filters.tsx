import type { UpdatesFacets } from "@hype/contracts/updates";
import { UPDATE_TYPE_LABELS } from "@hype/contracts/updates-limits";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Num } from "@/components/core/num";
import { ClearListFilters, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { type HubParams, hubHref } from "./hub-params";
import { kindClass } from "./update-card";
import { YearsRow } from "./years-row";

/**
 * One link per type that has entries (and "All"), each in its kind's colour
 * with its count, each with its own address, so a type is one click and
 * works without script. The chosen one is filled.
 */
export function TypeFilter({
	facets,
	params,
}: {
	facets: UpdatesFacets;
	params: HubParams;
}) {
	const total = facets.types.reduce((sum, t) => sum + t.count, 0);
	// Most entries first, so the row reads as the history's mix.
	const types = [...facets.types].sort((a, b) => b.count - a.count);
	return (
		<nav aria-label="Update types">
			<ul className="flex flex-wrap gap-1.5">
				<li>
					<Link
						aria-current={params.type ? undefined : "page"}
						className="upd-chip upd-chip-all"
						href={hubHref(params, { type: null })}
						scroll={false}
					>
						All
						<span className="upd-chip-count">
							<Num value={total} />
						</span>
					</Link>
				</li>
				{types.map((t) => (
					<li key={t.type}>
						<Link
							aria-current={params.type === t.type ? "page" : undefined}
							className={cn("upd-chip", kindClass(t.type))}
							href={hubHref(params, { type: t.type })}
							scroll={false}
						>
							<span aria-hidden className="upd-chip-dot" />
							{UPDATE_TYPE_LABELS[t.type]}
							<span className="upd-chip-count">
								<Num value={t.count} />
							</span>
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}

/** The share of the busiest year, for the bars behind the rail's rows. */
function shareOf(count: number, max: number) {
	return `${Math.max(6, Math.round((count / max) * 100))}%`;
}

/**
 * The years that have entries, newest first, with their counts: the year
 * filter and the quick jump in one. A tall rail beside the timeline on wide
 * screens, a row of chips that scrolls on a phone. Years with no entries
 * (2021) are not in the facets, so they never show.
 */
export function YearFilter({
	facets,
	params,
	variant,
}: {
	facets: UpdatesFacets;
	params: HubParams;
	variant: "rail" | "row";
}) {
	const { years } = facets;
	if (years.length < 2 && !params.year) {
		return null;
	}
	const max = Math.max(...years.map((y) => y.count), 1);
	const all = {
		href: hubHref(params, { year: null }),
		on: !params.year,
	};
	if (variant === "row") {
		return (
			<nav aria-label="Years" className="lg:hidden">
				<YearsRow current={params.year ?? null}>
					<li>
						<Link
							aria-current={all.on ? "page" : undefined}
							className="upd-chip upd-chip-all"
							href={all.href}
							scroll={false}
						>
							All years
						</Link>
					</li>
					{years.map((y) => (
						<li key={y.year}>
							<Link
								aria-current={params.year === y.year ? "page" : undefined}
								className="upd-chip upd-chip-all"
								href={hubHref(params, { year: y.year })}
								scroll={false}
							>
								{y.year}
								<span className="upd-chip-count">
									<Num value={y.count} />
								</span>
							</Link>
						</li>
					))}
				</YearsRow>
			</nav>
		);
	}
	return (
		<nav aria-label="Years" className="hidden lg:block">
			<p className="px-2.5 pb-2 font-medium text-muted-foreground text-xs">
				Jump to a year
			</p>
			<ul className="space-y-0.5">
				<li>
					<Link
						aria-current={all.on ? "page" : undefined}
						className="upd-rail-link"
						href={all.href}
						scroll={false}
					>
						<span className="font-medium">All years</span>
					</Link>
				</li>
				{years.map((y) => (
					<li key={y.year}>
						<Link
							aria-current={params.year === y.year ? "page" : undefined}
							className="upd-rail-link"
							href={hubHref(params, { year: y.year })}
							scroll={false}
						>
							<span
								aria-hidden
								className="upd-rail-bar"
								style={{ "--share": shareOf(y.count, max) } as CSSProperties}
							/>
							<span className="upd-rail-year">{y.year}</span>
							<span className="text-xs tabular-nums opacity-75">
								<Num value={y.count} />
							</span>
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}

/** Search (server side), with a way to clear it and the filters. */
export function HubToolbar() {
	return (
		<ListToolbar
			search={
				<ListSearch
					label="Search updates"
					placeholder="Search updates, e.g. smissmas"
				/>
			}
		>
			<ClearListFilters params={["type", "year"]} />
		</ListToolbar>
	);
}
