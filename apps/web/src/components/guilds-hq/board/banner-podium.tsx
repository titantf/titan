import { cn } from "@hype/ui/lib/utils";
import { UsersIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Num } from "@/components/core/num";

import { GuildBanner } from "../banner/guild-banner";
import { Moved, metalOf, TagPlate } from "../parts";
import type { BoardRow, Medal } from "../types";
import { ordinal } from "../words";

// Columns are fixed, so a board of one or two guilds keeps its winner in the
// middle.
const PLACES: { block: string; column: string; flag: string; medal: Medal }[] =
	[
		{
			block: "h-52 max-[19rem]:h-auto max-[19rem]:min-h-52",
			column: "col-start-2",
			flag: "w-20 sm:w-32",
			medal: "gold",
		},
		{
			block: "h-48 max-[19rem]:h-auto max-[19rem]:min-h-48",
			column: "col-start-1",
			flag: "w-16 sm:w-24",
			medal: "silver",
		},
		{
			block: "h-44 max-[19rem]:h-auto max-[19rem]:min-h-44",
			column: "col-start-3",
			flag: "w-16 sm:w-24",
			medal: "bronze",
		},
	];

/**
 * The top three as a podium of banners: each flag hangs over its block, the
 * winner in the middle, largest and highest. Read out best first.
 */
export function BannerPodium({
	hrefFor,
	rows,
	scoreLabel,
}: {
	hrefFor: (tag: string) => string;
	rows: BoardRow[];
	scoreLabel: string;
}) {
	const top = rows.slice(0, 3);
	if (top.length === 0) {
		return null;
	}
	return (
		<ol
			aria-label={`Top three by ${scoreLabel}`}
			className="grid grid-cols-3 items-end gap-2 pt-2 sm:gap-5 sm:px-10"
		>
			{top.map((row, index) => {
				const place = PLACES[index];
				if (!place) {
					return null;
				}
				const metal = metalOf(place.medal);
				return (
					<li
						className={cn(
							"row-start-1 flex min-w-0 flex-col items-center",
							place.column
						)}
						key={row.guild.id}
					>
						<GuildBanner
							className={cn("drop-shadow-md", place.flag)}
							flag={row.guild}
							size="md"
						/>
						<div
							className={cn(
								"relative mt-3 flex w-full flex-col items-center overflow-hidden rounded-t-xl bg-card px-1.5 pt-4 text-center sm:px-3",
								place.block
							)}
						>
							<span
								aria-hidden="true"
								className="absolute inset-x-0 top-0 h-1.5"
								style={{ backgroundColor: metal.face }}
							/>
							<span className="font-display font-extrabold text-3xl leading-none sm:text-4xl">
								<span className="sr-only">{ordinal(index + 1)} place: </span>
								<span aria-hidden="true">{index + 1}</span>
							</span>
							<Link
								className="mt-1.5 line-clamp-2 max-w-full shrink-0 font-semibold text-sm leading-tight hover:underline sm:text-base pointer-coarse:mt-0 pointer-coarse:pt-[7px]"
								href={hrefFor(row.guild.tag) as Route}
								prefetch={false}
							>
								{row.guild.name}
							</Link>
							<span className="mt-1 flex items-center gap-1.5">
								<TagPlate flag={row.guild} tag={row.guild.tag} />
								{row.positionYesterday === undefined ||
								row.position === null ? (
									<span className="inline-flex items-center gap-1 text-muted-foreground text-xs tabular-nums">
										<UsersIcon aria-hidden="true" className="size-3.5" />
										{row.memberCount}
										<span className="max-sm:sr-only">of {row.seats}</span>
										<span className="sr-only"> members</span>
									</span>
								) : (
									<Moved
										position={row.position}
										yesterday={row.positionYesterday}
									/>
								)}
							</span>
							<span className="mt-auto pt-2 pb-3">
								<span className="block font-display font-extrabold text-lg tabular-nums leading-none sm:text-2xl">
									<Num value={row.score} />
									<span className="sr-only"> {scoreLabel}</span>
								</span>
								{row.hours === undefined ? null : (
									<span className="mt-1 block text-muted-foreground text-xs tabular-nums">
										<Num value={Math.round(row.hours)} /> h
										<span className="max-sm:sr-only"> played</span>
									</span>
								)}
							</span>
						</div>
					</li>
				);
			})}
		</ol>
	);
}
