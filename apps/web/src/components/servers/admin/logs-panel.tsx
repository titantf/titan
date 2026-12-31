"use client";

import { Badge } from "@hype/ui/components/badge";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useCursorList } from "@/components/market/use-cursor-list";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { ADMIN_SEEDS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { ListLoadMore, ListState } from "../list-state";
import { PanelCard } from "./panel-card";

interface Seed {
	broadcasted: boolean;
	createdAt: string;
	id: string;
	name: string;
	server: string | null;
	steamId: string;
}
interface Connect {
	createdAt: string;
	id: string;
	ip: string;
	map: string;
	server: string;
	steamId: string;
}

/** Seed requests (heartbeat_seed) + connect log (connect). */
export function LogsPanel() {
	const seeds = useQuery({
		queryFn: () => api.get<{ items: Seed[] }>("/api/servers/admin/seeds"),
		queryKey: ADMIN_SEEDS_KEY,
		refetchInterval: livePoll(30_000),
	});
	const { items: connectItems, query: connects } = useCursorList<Connect>({
		params: { limit: 50 },
		path: "/api/servers/admin/connects",
		queryKey: ["servers", "admin", "connects"],
	});
	return (
		<div className="grid items-start gap-4 xl:grid-cols-2">
			<PanelCard contentClassName="px-0" title="Seed requests">
				<ListState
					emptyTitle="No seed requests"
					errorTitle="Couldn't load seed requests"
					inset
					isEmpty={!seeds.data?.items.length}
					query={seeds}
					rowClassName="h-6"
					rows={6}
				>
					<SeedsTable seeds={seeds.data?.items ?? []} />
				</ListState>
			</PanelCard>
			{/* In one column it shows once the height of the list above is known, so it never jumps down. */}
			<PanelCard
				className={cn(seeds.isPending && "max-xl:invisible")}
				contentClassName="px-0"
				title="Recent connects"
			>
				<ListState
					emptyTitle="No connects logged"
					errorTitle="Couldn't load connects"
					inset
					isEmpty={connectItems.length === 0}
					query={connects}
					rowClassName="h-6"
					rows={6}
				>
					<ConnectsTable connects={connectItems} />
					<ListLoadMore query={connects} />
				</ListState>
			</PanelCard>
		</div>
	);
}

/** Without room for a column of their own, server and time go under the name. */
const FACTS = "mt-0.5 flex flex-wrap gap-x-3 text-muted-foreground";

function SeedsTable({ seeds }: { seeds: readonly Seed[] }) {
	return (
		<div className="@container">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="pl-4">Player</TableHead>
						<TableHead className="hidden @lg:table-cell">Server</TableHead>
						<TableHead className="hidden @lg:table-cell">When</TableHead>
						<TableHead className="pr-4">Discord</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{seeds.map((s) => (
						<TableRow key={s.id}>
							<TableCell className="wrap-anywhere w-full min-w-0 max-w-0 whitespace-normal pl-4 text-xs">
								{s.name || s.steamId}
								<span className={cn(FACTS, "@lg:hidden")}>
									<span className="font-mono">{s.server ?? "No server"}</span>
									<RelativeTime date={s.createdAt} />
								</span>
							</TableCell>
							<TableCell className="hidden font-mono text-xs @lg:table-cell">
								{s.server ?? "-"}
							</TableCell>
							<TableCell className="hidden text-muted-foreground text-xs @lg:table-cell">
								<RelativeTime date={s.createdAt} />
							</TableCell>
							<TableCell className="pr-4">
								<Badge variant={s.broadcasted ? "secondary" : "outline"}>
									{s.broadcasted ? "sent" : "pending"}
								</Badge>
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

function ConnectsTable({ connects }: { connects: readonly Connect[] }) {
	return (
		<div className="@container">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="pl-4">SteamID</TableHead>
						<TableHead className="hidden @2xl:table-cell">Server</TableHead>
						<TableHead className="hidden @2xl:table-cell">Map</TableHead>
						<TableHead className="pr-4">When</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{connects.map((c) => (
						<TableRow key={c.id}>
							<TableCell className="wrap-anywhere w-full min-w-0 max-w-0 whitespace-normal pl-4 font-mono text-xs">
								{c.steamId}
								<span className={cn(FACTS, "@2xl:hidden")}>
									<span className="font-sans">{c.server || c.ip}</span>
									<span>{c.map}</span>
								</span>
							</TableCell>
							<TableCell
								className="hidden max-w-48 truncate text-xs @2xl:table-cell"
								title={c.server || c.ip}
							>
								{c.server || c.ip}
							</TableCell>
							<TableCell className="hidden font-mono text-xs @2xl:table-cell">
								{c.map}
							</TableCell>
							<TableCell className="pr-4 text-muted-foreground text-xs">
								<RelativeTime date={c.createdAt} />
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}
