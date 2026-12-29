import { AvatarFallback } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Num } from "@/components/core/num";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { steamIdOfHref } from "@/lib/profile-href";
import { formatWhole } from "./logic";
import type { CommunityContributor } from "./types";
import "@/community.css";

const METALS = ["gold", "silver", "bronze"] as const;

const NOT_LETTERS = /[^\p{L}\p{N} ]/gu;
const SPACES = /\s+/;

/** One or two letters for a player without a picture. */
export function initials(name: string): string {
	const letters = name
		.replace(NOT_LETTERS, "")
		.trim()
		.split(SPACES)
		.map((w) => [...w][0] ?? "")
		.slice(0, 2)
		.join("");
	return (letters || [...name][0] || "?").toUpperCase();
}

/**
 * The top contributors: medals for 1 to 3, then numbers, each with a share
 * bar against the leader. Styles: `.cg-top` in community.css.
 */
export function TopContributors({
	top,
	unit,
	title = "Top 10",
	note = "The top 10 earn bonus credits",
	className,
}: {
	top: CommunityContributor[];
	unit: string;
	title?: string;
	note?: string;
	className?: string;
}) {
	const rows = top.toSorted((a, b) => a.rank - b.rank).slice(0, 10);
	const lead = Math.max(1, rows[0]?.amount ?? 1);
	return (
		<section className={cn("cg-top", className)}>
			<header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
				<h3 className="font-bold text-base">{title}</h3>
				{note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
			</header>
			{rows.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No one has added to this goal yet. Be the first.
				</p>
			) : (
				<ol className="mt-3 space-y-1">
					{rows.map((r) => {
						const metal = METALS[r.rank - 1];
						const steamId = steamIdOfHref(r.href);
						const name = r.href ? (
							<Link className="hover:underline" href={r.href as Route}>
								{r.name}
							</Link>
						) : (
							r.name
						);
						return (
							<li
								className="cg-top-row"
								data-metal={metal}
								key={`${r.rank}-${r.href ?? r.name}`}
								style={
									{
										"--cg-share": `${Math.max(4, (r.amount / lead) * 100)}%`,
									} as CSSProperties
								}
							>
								{metal ? (
									<span className="cg-medal" data-metal={metal}>
										<span className="sr-only">Rank </span>
										{r.rank}
									</span>
								) : (
									<span className="cg-rank">
										<span className="sr-only">Rank </span>
										{r.rank}
									</span>
								)}
								<PlayerPicture
									aria-hidden="true"
									className="size-8"
									fallback={
										<AvatarFallback className="font-bold text-[0.6875rem]">
											{initials(r.name)}
										</AvatarFallback>
									}
									player={{ avatar: r.avatarUrl, name: r.name, steamId }}
								/>
								<span className="min-w-0 flex-1">
									{/* On a phone the marks go under a name that has no room beside them. */}
									<span className="flex flex-wrap items-center gap-x-1.5">
										<span className="truncate font-semibold text-sm">
											{name}
										</span>
										<PlayerLevel marks="icon" steamId={steamId} />
									</span>
									<span aria-hidden="true" className="cg-share" />
								</span>
								<span
									className="shrink-0 font-bold text-sm tabular-nums"
									title={`${formatWhole(r.amount)} ${unit}`}
								>
									<Num value={r.amount} />
									<span className="sr-only"> {unit}</span>
								</span>
							</li>
						);
					})}
				</ol>
			)}
		</section>
	);
}
