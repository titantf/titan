import Link from "next/link";

import { Flag } from "@/components/core/flag";
import type { BrowserResponse } from "@/components/servers/types";
import {
	LiveDot,
	liveServers,
	liveTotals,
} from "@/components/social/home-rail";
import { formatNumber } from "@/lib/format";

/**
 * The front page's live board: players right now and the five fullest
 * servers, with the way to the full list. Rendered only while the server
 * list is open (landing.tsx wraps it in OpenSection).
 */
export function LiveBoard({ servers }: { servers: BrowserResponse | null }) {
	const live = liveServers(servers).slice(0, 5);
	const totals = liveTotals(servers);
	return (
		<div>
			<div className="flex items-center justify-between gap-3">
				<h3 className="flex items-center gap-2.5 font-display font-extrabold text-2xl uppercase leading-none">
					<LiveDot />
					{formatNumber(totals.players)} playing now
				</h3>
				<Link
					className="shrink-0 rounded-full font-bold text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href="/servers"
				>
					All servers
				</Link>
			</div>
			{live.length > 0 ? (
				<ul className="mt-3">
					{live.map((server) => {
						const players = server.state?.players ?? 0;
						const slots = server.state?.slots ?? 0;
						const fill = slots > 0 ? Math.min(100, (players / slots) * 100) : 0;
						return (
							<li
								className="flex items-center gap-3 border-foreground/10 border-t py-2.5"
								key={server.id}
							>
								<Flag
									className="h-4 w-6"
									code={server.flagId || server.countryId}
								/>
								<span className="min-w-0 flex-1">
									<span className="block truncate font-semibold text-sm">
										{server.state?.hostname || server.address}
									</span>
									<span className="block truncate text-muted-foreground text-xs">
										{server.state?.mapName ||
											server.state?.map ||
											"Loading map"}
									</span>
								</span>
								<span
									aria-hidden="true"
									className="@md:block hidden h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-foreground/10"
								>
									<span
										className="block h-full rounded-full bg-[var(--tl-blu)]"
										style={{ width: `${fill}%` }}
									/>
								</span>
								<span className="w-14 shrink-0 text-right font-bold font-mono text-sm">
									{players}
									<span className="font-normal text-muted-foreground">
										/{slots}
									</span>
								</span>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="mt-3 border-foreground/10 border-t pt-3 text-muted-foreground text-sm">
					No server is reporting right now. The server list shows every server
					and when it last answered.
				</p>
			)}
		</div>
	);
}
