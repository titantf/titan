import { formatCompact, formatNumber } from "@/lib/format";

/**
 * The numbers of "The community" in the home rail. Three equal columns could
 * not hold the player count ("295.9K" ran into "new today"), so the count is
 * the headline on a row of its own, every digit shown: it has the whole card
 * and fits up to nine digits. The two counts of today share the row under it,
 * half the card each, in compact form ("12.3K"), which never has more than
 * six characters; their exact figures are in the title.
 */
export function CommunityStats({
	newToday,
	players,
	visitorsToday,
}: {
	newToday: number;
	players: number;
	visitorsToday: number;
}) {
	const today = [
		{ label: "new today", value: newToday },
		{ label: "visitors today", value: visitorsToday },
	];
	return (
		<dl className="grid grid-cols-2 gap-x-3 gap-y-4" data-community-stats="">
			<div className="col-span-2 flex min-w-0 flex-col-reverse">
				<dt className="mt-1 text-muted-foreground text-xs">players</dt>
				<dd className="font-black font-display text-[40px] leading-none [overflow-wrap:anywhere]">
					{formatNumber(players)}
				</dd>
			</div>
			{today.map((stat) => (
				<div className="flex min-w-0 flex-col-reverse" key={stat.label}>
					<dt className="mt-1 text-muted-foreground text-xs">{stat.label}</dt>
					<dd
						className="font-black font-display text-[28px] leading-none [overflow-wrap:anywhere]"
						title={formatNumber(stat.value)}
					>
						{formatCompact(stat.value)}
					</dd>
				</div>
			))}
		</dl>
	);
}
