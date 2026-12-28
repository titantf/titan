import { cn } from "@hype/ui/lib/utils";
import { SwordsIcon } from "lucide-react";
import Link from "next/link";

import { OpenSection } from "@/components/core/open-section";
import { ViewerDate } from "@/components/core/viewer-date";
import { modeCover } from "@/components/servers/modes";
import { formatDayUtc } from "@/lib/format";

import { EventBanner } from "./event-banner";
import type { RaidsResponse } from "./types";

type Raid = NonNullable<RaidsResponse["current"]>;

/** A raid runs from 00:01 UTC on its day ("2026-12-27") to 00:01 on the next. */
const RAID_END_MS = 86_400_000 + 60_000;
const raidEnd = (day: string): number => Date.parse(day) + RAID_END_MS;

/** The TF2 picture of a raid gamemode ("MvM x1000"): that of its game mode. */
export function raidCover(gamemode: string): string {
	const name = gamemode.toLowerCase();
	if (name.includes("machine attacks")) {
		return modeCover("machineattacks");
	}
	if (name.includes("mvm")) {
		return modeCover("mvm");
	}
	return modeCover(name.includes("dodgeball") ? "dodgeball" : "classic");
}

/** Today's raid, on the picture of its gamemode. */
export function TodaysRaid({ raid }: { raid: Raid }) {
	return (
		<section>
			<EventBanner
				className="flex min-h-80 flex-col justify-end rounded-2xl p-5 text-white sm:min-h-96 sm:p-8"
				event={{ banner: raidCover(raid.gamemode), id: raid.id }}
				priority
			>
				<div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
				<div className="relative">
					<p className="flex items-center gap-2 font-semibold text-sm">
						<SwordsIcon aria-hidden="true" className="size-4" /> Today's raid ·{" "}
						{formatDayUtc(raid.day)}
					</p>
					<h2 className="mt-2 text-balance font-display font-extrabold text-5xl uppercase leading-none sm:text-7xl">
						{raid.gamemode}
					</h2>
					<p className="mt-3 max-w-xl text-pretty text-white/85">
						2X gems and experience points on {raid.gamemode} servers, until{" "}
						<ViewerDate at={raidEnd(raid.day)} format="time" />.
					</p>
					<OpenSection href="/servers">
						<Link
							className="mt-5 inline-flex h-11 items-center rounded-xl bg-white px-5 font-semibold text-black outline-none transition-colors hover:bg-white/85 focus-visible:ring-3 focus-visible:ring-white/60"
							href="/servers"
						>
							Find a server
						</Link>
					</OpenSection>
				</div>
			</EventBanner>
		</section>
	);
}

/** The raids before today's, newest first. */
export function PreviousRaids({ raids }: { raids: readonly Raid[] }) {
	return (
		<ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
			{raids.map((raid) => (
				<li className="overflow-hidden rounded-2xl bg-card" key={raid.id}>
					<EventBanner
						className="aspect-video"
						event={{ banner: raidCover(raid.gamemode), id: raid.id }}
					/>
					<div className="px-3 py-2.5">
						<p className="font-display font-extrabold text-lg uppercase leading-tight">
							{raid.gamemode}
						</p>
						<p className="text-muted-foreground text-sm tabular-nums">
							{formatDayUtc(raid.day)}
						</p>
					</div>
				</li>
			))}
		</ul>
	);
}

/** Every gamemode a raid can be on; today's stands out. */
export function RaidRotation({
	current,
	pool,
}: {
	current?: string;
	pool: readonly string[];
}) {
	return (
		<ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-1">
			{pool.map((gamemode) => (
				<li
					className={cn(
						"flex items-center gap-3 rounded-xl p-1.5",
						gamemode === current && "bg-tint"
					)}
					key={gamemode}
				>
					<EventBanner
						className="aspect-video w-20 shrink-0 rounded-lg"
						event={{ banner: raidCover(gamemode), id: gamemode }}
					/>
					<span className="min-w-0 font-medium text-sm">{gamemode}</span>
					{gamemode === current ? (
						<span className="ml-auto pr-2 text-muted-foreground text-xs">
							Today
						</span>
					) : null}
				</li>
			))}
		</ul>
	);
}
