import type { PlayerTitles } from "@hype/contracts/titles";
import type { Route } from "next";
import Link from "next/link";

import { formatDate } from "@/lib/format";

import { TitleChip } from "./title-chip";

/** Noon of a UTC day key, so the date reads the same in the time zones around it. */
const dayDate = (day: string) => `${day}T12:00:00Z`;

const timesText = (times: number): string => {
	if (times === 1) {
		return "once";
	}
	return times === 2 ? "twice" : `${times} times`;
};

/**
 * A profile's titles: the ones held right now as labelled chips with the
 * number that won them, and one quiet line of history ("Gift Giver 3 times,
 * last on Nov 28, 2026"). Renders nothing for a player who never held one.
 */
export function ProfileTitles({ titles }: { titles: PlayerTitles | null }) {
	if (!titles || titles.current.length + titles.history.length === 0) {
		return null;
	}
	return (
		<section aria-label="Titles" className="bg-card space-y-2 rounded-xl p-4">
			{titles.current.length > 0 ? (
				<ul className="flex flex-wrap items-center gap-x-5 gap-y-2">
					{titles.current.map((held) => (
						<li className="flex min-w-0 items-center gap-2" key={held.id}>
							<TitleChip label title={{ id: held.id }} />
							<span className="text-muted-foreground text-[13px]">
								{held.text}
								{held.boostPct > 0 ? `, +${held.boostPct}% XP in game` : ""}
							</span>
						</li>
					))}
				</ul>
			) : null}
			{titles.history.length > 0 ? (
				<p className="text-muted-foreground text-[13px] leading-relaxed">
					{titles.history.map((row, i) => (
						<span key={row.id}>
							{i > 0 ? ". " : ""}
							<span className="text-foreground font-medium">{row.name}</span>{" "}
							{timesText(row.times)}, last on {formatDate(dayDate(row.lastDay))}
						</span>
					))}
					.{" "}
					<Link
						className="text-brand-text font-medium underline-offset-2 hover:underline"
						href={"/titles" as Route}
						prefetch={false}
					>
						All titles
					</Link>
				</p>
			) : null}
		</section>
	);
}
