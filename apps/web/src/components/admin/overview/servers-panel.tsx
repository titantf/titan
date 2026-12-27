import type {
	OverviewServer,
	OverviewServerHealth,
} from "@hype/contracts/admin-overview";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { Flag } from "@/components/core/flag";
import { Num } from "@/components/core/num";

/** Rows a phone shows before "All servers". */
const PHONE_ROWS = 5;

const HEALTH: Record<OverviewServerHealth, { dot: string; label: string }> = {
	down: { dot: "bg-chart-2", label: "Down" },
	ok: { dot: "bg-chart-4", label: "Up" },
	slow: { dot: "bg-chart-3", label: "Slow to report" },
};

/**
 * Every listed server, most players first: flag, name, map, how full it is
 * and whether it reports in, in words when it does not. A row opens the
 * server's page.
 */
export function ServersPanel({
	allHref,
	servers,
}: {
	/** The full list: the registry for admins, the public list otherwise. */
	allHref: Route;
	servers: OverviewServer[];
}) {
	return (
		<Panel>
			<PanelTitle
				actions={
					<Link
						className="hidden text-muted-foreground text-sm hover:text-foreground md:inline"
						href={allHref}
					>
						All servers
					</Link>
				}
				title="Servers"
			/>
			{servers.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No servers are listed right now.
				</p>
			) : (
				<ul className="mt-3 space-y-1">
					{servers.map((server, i) => (
						<li
							className={i < PHONE_ROWS ? undefined : "hidden md:block"}
							key={server.id}
						>
							<ServerRow server={server} />
						</li>
					))}
				</ul>
			)}
			{servers.length > PHONE_ROWS ? (
				<Link
					className="mt-2 inline-block text-muted-foreground text-sm hover:text-foreground md:hidden"
					href={allHref}
				>
					All servers
				</Link>
			) : null}
		</Panel>
	);
}

function ServerRow({ server }: { server: OverviewServer }) {
	const health = HEALTH[server.health];
	const ok = server.health === "ok";
	const full =
		server.maxPlayers > 0
			? Math.min(100, (server.players / server.maxPlayers) * 100)
			: 0;
	return (
		<Link
			className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
			href={`/servers/${server.id}` as Route}
		>
			<Flag code={server.flag} />
			<span className="min-w-0 flex-1">
				<span className="block truncate font-medium text-sm">
					{server.name}
				</span>
				<span className="block truncate text-muted-foreground text-xs">
					{ok ? null : (
						<span className="font-medium text-foreground">
							{health.label}.{" "}
						</span>
					)}
					{server.map || "No map"}
				</span>
			</span>
			<span className="flex shrink-0 flex-col items-end gap-1">
				<span className="text-xs tabular-nums">
					<Num value={server.players} />/<Num value={server.maxPlayers} />
					<span className="sr-only"> players</span>
				</span>
				<span aria-hidden className="block h-1 w-14 rounded-full bg-tint">
					<span
						className="block h-full rounded-full bg-chart-1"
						style={{ width: `${full}%` }}
					/>
				</span>
			</span>
			<span
				className={cn("size-2 shrink-0 rounded-full", health.dot)}
				title={health.label}
			/>
			{ok ? <span className="sr-only">{health.label}</span> : null}
		</Link>
	);
}
