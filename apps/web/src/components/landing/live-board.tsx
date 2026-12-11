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
				<h3 className="font-display flex items-center gap-2.5 text-2xl leading-none font-extrabold uppercase">
					<LiveDot />
					{formatNumber(totals.players)} playing now
				</h3>
				<Link
					className="focus-visible:ring-ring shrink-0 rounded-full text-sm font-bold underline-offset-4 outline-none hover:underline focus-visible:ring-2"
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
								className="border-foreground/10 flex items-center gap-3 border-t py-2.5"
								key={server.id}
							>
								<Flag
									className="h-4 w-6"
									code={server.flagId || server.countryId}
								/>
								<span className="min-w-0 flex-1">
									<span className="block truncate text-sm font-semibold">
										{server.state?.hostname || server.address}
									</span>
									<span className="text-muted-foreground block truncate text-xs">
										{server.state?.mapName ||
											server.state?.map ||
											"Loading map"}
									</span>
								</span>
								<span
									aria-hidden="true"
									className="bg-foreground/10 hidden h-1.5 w-24 shrink-0 overflow-hidden rounded-full @md:block"
								>
									<span
										className="block h-full rounded-full bg-[var(--tl-blu)]"
										style={{ width: `${fill}%` }}
									/>
								</span>
								<span className="w-14 shrink-0 text-right font-mono text-sm font-bold">
									{players}
									<span className="text-muted-foreground font-normal">
										/{slots}
									</span>
								</span>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="border-foreground/10 text-muted-foreground mt-3 border-t pt-3 text-sm">
					No server is reporting right now. The server list shows every server
					and when it last answered.
				</p>
			)}
		</div>
	);
}
