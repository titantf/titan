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
		<div className="grid gap-4 xl:grid-cols-2">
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
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="pl-4">When</TableHead>
								<TableHead>Player</TableHead>
								<TableHead>Server</TableHead>
								<TableHead className="pr-4">Discord</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{seeds.data?.items.map((s) => (
								<TableRow key={s.id}>
									<TableCell className="pl-4 text-muted-foreground text-xs">
										<RelativeTime date={s.createdAt} />
									</TableCell>
									<TableCell className="text-xs">
										{s.name || s.steamId}
									</TableCell>
									<TableCell className="font-mono text-xs">
										{s.server ?? "-"}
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
				</ListState>
			</PanelCard>
			<PanelCard contentClassName="px-0" title="Recent connects">
				<ListState
					emptyTitle="No connects logged"
					errorTitle="Couldn't load connects"
					inset
					isEmpty={connectItems.length === 0}
					query={connects}
					rowClassName="h-6"
					rows={6}
				>
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="pl-4">When</TableHead>
								<TableHead>SteamID</TableHead>
								<TableHead>Server</TableHead>
								<TableHead className="pr-4">Map</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{connectItems.map((c) => (
								<TableRow key={c.id}>
									<TableCell className="pl-4 text-muted-foreground text-xs">
										<RelativeTime date={c.createdAt} />
									</TableCell>
									<TableCell className="font-mono text-xs">
										{c.steamId}
									</TableCell>
									<TableCell className="max-w-48 truncate text-xs">
										{c.server || c.ip}
									</TableCell>
									<TableCell className="pr-4 font-mono text-xs">
										{c.map}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
					<ListLoadMore query={connects} />
				</ListState>
			</PanelCard>
		</div>
	);
}
