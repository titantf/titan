"use client";

import {
	ADMIN_XP_SOURCE_NAMES,
	type AdminBadge,
	type AdminXpSourceTotal,
} from "@hype/contracts/admin-xp";
import { AdminRankBadge } from "@/components/admin-xp/rank-badge";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { Num } from "@/components/core/num";

/** XP and actions per source, largest first, then the total (#1202). */
function SourceList({
	rows,
	total,
}: {
	rows: AdminXpSourceTotal[];
	total: number;
}) {
	const sorted = rows
		.filter((r) => r.count > 0 || r.xp !== 0)
		.sort((a, b) => b.xp - a.xp);
	return (
		<ul className="space-y-1.5 text-sm">
			{sorted.map((r) => (
				<li
					className="flex items-baseline justify-between gap-3"
					key={r.source}
				>
					<span className="min-w-0 truncate">
						{ADMIN_XP_SOURCE_NAMES[r.source] ?? r.source}
					</span>
					<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
						<Num value={r.count} /> {r.count === 1 ? "action" : "actions"}
						{" · "}
						<span className="font-medium text-foreground">
							<Num suffix=" XP" value={r.xp} />
						</span>
					</span>
				</li>
			))}
			<li className="flex items-baseline justify-between gap-3 border-t pt-1.5 font-medium">
				<span>Total</span>
				<span className="tabular-nums">
					<Num suffix=" XP" value={total} />
				</span>
			</li>
		</ul>
	);
}

/** The section of the badge window under the team levels (#1202). */
export function teamXpSources(badge: AdminBadge) {
	const rows = badge.bySource ?? [];
	return rows.length === 0 || badge.xp === undefined ? null : (
		<section className="space-y-2 rounded-2xl bg-muted/40 p-4">
			<h3 className="font-semibold text-sm">Where the team XP came from</h3>
			<SourceList rows={rows} total={badge.xp} />
		</section>
	);
}

/**
 * The admin level chip of a public profile (#1203). It opens the badge window
 * (#1430) on the team levels, with the XP per source when the payload has it.
 */
export function ProfileAdminXpChip({
	badge,
	who,
}: {
	badge: AdminBadge | null | undefined;
	/** Whose level: "You", or the player's name. */
	who: string;
}) {
	const chip = <AdminRankBadge badge={badge} variant="level" />;
	return badge ? (
		<BadgeTrigger
			className="inline-flex max-w-full rounded-xl"
			request={{
				extra: teamXpSources(badge),
				source: { badge, kind: "team" },
				who,
			}}
		>
			{chip}
		</BadgeTrigger>
	) : (
		chip
	);
}
