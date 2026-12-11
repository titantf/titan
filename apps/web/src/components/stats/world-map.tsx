// The World Map page body (legacy worldmap.php): players by country on a
// MapLibre globe (components/maps/globe-map.tsx), game server locations as
// pins, and the full list beside it. Server component: the globe is the only
// client part, and it fetches its country shapes itself. The 24h / all-time
// switch is a `?view=` link.
import type { WorldMapData } from "@hype/contracts/stats";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { Flag } from "@/components/core/flag";
import type { GlobePin } from "@/components/maps/globe-map";
import { GlobeMap } from "@/components/maps/globe-map";
import { fmt } from "./format";

export type WorldMapView = "24h" | "all";

export const parseWorldMapView = (v: unknown): WorldMapView =>
	v === "24h" ? "24h" : "all";

const REGION_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/** "SG" -> "Singapore"; an unknown code stays as it is. */
export function countryName(code: string): string {
	try {
		return REGION_NAMES.of(code.toUpperCase()) ?? code;
	} catch {
		return code;
	}
}

/** Game server locations as pins, sized by how many servers each has. */
export function serverPins(markers: WorldMapData["markers"]): GlobePin[] {
	const most = Math.max(1, ...markers.map((m) => m.servers));
	return markers.map((m) => ({
		id: m.id,
		label: `${m.name}, ${fmt(m.servers)} server${m.servers === 1 ? "" : "s"}`,
		lat: m.latLng[0],
		lng: m.latLng[1],
		note: m.servers > 0 ? fmt(m.servers) : undefined,
		size: m.servers / most,
		tone: m.servers > 0 ? "idle" : "down",
	}));
}

export function WorldMap({
	data,
	view = "all",
	hrefFor,
}: {
	data: WorldMapData;
	view?: WorldMapView;
	/** Link to the page showing another view (keeps other search params). */
	hrefFor: (view: WorldMapView) => string;
}) {
	const series = view === "24h" ? data.last24h : data.allTime;
	const ranked = Object.entries(series.countries).sort((a, b) => b[1] - a[1]);

	return (
		<div className="grid gap-4 lg:grid-cols-[1fr_280px]">
			<div className="bg-card relative overflow-hidden rounded-2xl">
				<GlobeMap
					className="aspect-square max-h-[640px] w-full sm:aspect-[4/3]"
					countries={series.countries}
					fallback={
						<p className="text-muted-foreground flex aspect-[4/3] items-center justify-center p-6 text-center text-sm">
							Your browser can't draw the map. Every country is in the list.
						</p>
					}
					label="Globe of players by country, with game server locations"
					pins={serverPins(data.markers)}
				/>
				<nav aria-label="Time range" className="absolute bottom-3 left-3 flex">
					{(
						[
							["24h", `24H (${fmt(data.last24h.total)})`],
							["all", `All Time (${fmt(data.allTime.total)})`],
						] as const
					).map(([value, text], i) => (
						<Link
							aria-current={view === value ? "page" : undefined}
							className={cn(
								buttonVariants({
									size: "sm",
									variant: view === value ? "default" : "outline",
								}),
								i === 0 ? "rounded-r-none" : "-ml-px rounded-l-none"
							)}
							href={hrefFor(value) as Route}
							key={value}
							replace
							scroll={false}
						>
							{text}
						</Link>
					))}
				</nav>
			</div>
			<div className="bg-card overflow-hidden rounded-2xl">
				<p className="px-3 pt-3 pb-2 text-xs font-medium">
					{view === "24h"
						? "Active in the last 24 hours"
						: "Registered players"}
				</p>
				<ol
					aria-label="Players by country"
					className="focus-visible:ring-ring max-h-[560px] overflow-y-auto px-1.5 pb-1.5 text-[13px] outline-none focus-visible:ring-2"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable list must be keyboard-reachable
					tabIndex={0}
				>
					{ranked.length === 0 ? (
						<li className="text-muted-foreground px-3 py-6 text-center text-xs">
							No players yet.
						</li>
					) : (
						ranked.map(([code, n]) => (
							<li
								className="even:bg-tint flex items-center justify-between gap-2 rounded-lg px-2 py-1.5"
								key={code}
							>
								<span className="flex min-w-0 items-center gap-2">
									<Flag code={code} />
									<span className="truncate">{countryName(code)}</span>
								</span>
								<span className="tabular-nums">{fmt(n)}</span>
							</li>
						))
					)}
				</ol>
			</div>
		</div>
	);
}
