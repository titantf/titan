import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { formatNumber } from "@/lib/format";

import { GuildBanner } from "../banner/guild-banner";
import { Moved, metalOf, TagPlate } from "../parts";
import type { BoardRow, Medal } from "../types";
import { ordinal } from "../words";

const PLACES: { block: string; flag: string; medal: Medal; order: string }[] = [
	{
		block: "h-40 sm:h-44",
		flag: "w-20 sm:w-32",
		medal: "gold",
		order: "order-2",
	},
	{
		block: "h-36 sm:h-40",
		flag: "w-16 sm:w-24",
		medal: "silver",
		order: "order-1",
	},
	{
		block: "h-32 sm:h-36",
		flag: "w-16 sm:w-24",
		medal: "bronze",
		order: "order-3",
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
			className="grid grid-cols-3 items-end gap-2 border-b-4 px-1 pt-2 sm:gap-5 sm:px-10"
		>
			{top.map((row, index) => {
				const place = PLACES[index];
				if (!place) {
					return null;
				}
				const metal = metalOf(place.medal);
				return (
					<li
						className={cn("flex min-w-0 flex-col items-center", place.order)}
						key={row.guild.id}
					>
						<GuildBanner
							className={cn("drop-shadow-md", place.flag)}
							flag={row.guild}
							size="md"
						/>
						<div
							className={cn(
								"mt-3 flex w-full flex-col items-center rounded-t-xl border border-b-0 bg-card px-1.5 pt-2 text-center sm:px-3",
								place.block
							)}
							style={{ borderTopColor: metal.face, borderTopWidth: 5 }}
						>
							<span className="font-display font-extrabold text-3xl leading-none sm:text-4xl">
								<span className="sr-only">{ordinal(index + 1)} place: </span>
								<span aria-hidden="true">{index + 1}</span>
							</span>
							<Link
								className="mt-1.5 line-clamp-2 max-w-full shrink-0 font-semibold text-sm leading-tight hover:underline sm:text-base"
								href={hrefFor(row.guild.tag) as Route}
								prefetch={false}
							>
								{row.guild.name}
							</Link>
							<span className="mt-1 flex items-center gap-1.5">
								<TagPlate tag={row.guild.tag} />
								<Moved
									position={row.position}
									yesterday={row.positionYesterday}
								/>
							</span>
							<span className="mt-auto pb-2 font-display font-extrabold text-lg tabular-nums leading-none sm:text-2xl">
								{formatNumber(row.score)}
								<span className="sr-only"> {scoreLabel}</span>
							</span>
						</div>
					</li>
				);
			})}
		</ol>
	);
}
