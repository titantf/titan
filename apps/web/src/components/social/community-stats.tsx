import { Num } from "@/components/core/num";

/**
 * The numbers of "The community" in the home rail. Three equal columns could
 * not hold the player count ("295.9K" ran into "new today"), so the count is
 * the headline on a row of its own. Every count follows the site's one number
 * rule (`Num`): in full below 10,000, then "12.3K" and "4.5M", with the exact
 * figure in the title and for screen readers.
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
					<Num value={players} />
				</dd>
			</div>
			{today.map((stat) => (
				<div className="flex min-w-0 flex-col-reverse" key={stat.label}>
					<dt className="mt-1 text-muted-foreground text-xs">{stat.label}</dt>
					<dd className="font-black font-display text-[28px] leading-none [overflow-wrap:anywhere]">
						<Num value={stat.value} />
					</dd>
				</div>
			))}
		</dl>
	);
}
