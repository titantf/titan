"use client";

import { Badge } from "@hype/ui/components/badge";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useState } from "react";

import { useCursorList } from "@/components/market/use-cursor-list";
import { RelativeTime } from "@/components/site/relative-time";

import { ListLoadMore, ListState } from "../../list-state";
import { PanelCard } from "../panel-card";
import { ANY, AnySelect } from "./any-select";
import { EVENT_STATUSES, eventAuditParams } from "./event-filters";
import type { GameEventRow } from "./types";

const STATUS_OPTIONS = EVENT_STATUSES.map((s) => ({ label: s, value: s }));

/** The audit log of game events, newest first, with its filter bar. */
export function EventsCard({ serverId }: { serverId: string | null }) {
	const [status, setStatus] = useState<string>(ANY);
	const [flagged, setFlagged] = useState(false);
	const [type, setType] = useState("");
	const [steamId, setSteamId] = useState("");
	const filters = eventAuditParams({
		flagged,
		serverId,
		status: status === ANY ? null : status,
		steamId,
		type,
	});
	const { items, query: events } = useCursorList<GameEventRow>({
		params: { limit: 50, ...filters },
		path: "/api/game/v1/admin/events",
		queryKey: ["game", "admin", "events", filters],
	});
	return (
		<PanelCard
			contentClassName="px-0"
			header={
				<div className="flex flex-wrap items-center gap-2">
					<AnySelect
						anyLabel="Any status"
						className="w-32"
						label="Event status"
						onChange={setStatus}
						options={STATUS_OPTIONS}
						value={status}
					/>
					<Input
						aria-label="Event type"
						className="w-44"
						onChange={(e) => setType(e.target.value)}
						placeholder="Type, e.g. items.equip"
						value={type}
					/>
					<Input
						aria-label="SteamID64"
						className="w-48"
						onChange={(e) => setSteamId(e.target.value)}
						placeholder="SteamID64"
						value={steamId}
					/>
					<div className="flex items-center gap-2 text-sm">
						<Switch
							checked={flagged}
							id="game-events-flagged"
							onCheckedChange={setFlagged}
						/>
						<label htmlFor="game-events-flagged">Flagged only</label>
					</div>
				</div>
			}
			headerClassName="space-y-3"
			title="Event audit"
		>
			<ListState
				emptyTitle="No events match"
				errorTitle="Couldn't load game events"
				inset
				isEmpty={items.length === 0}
				query={events}
				rowClassName="h-6"
				rows={8}
			>
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead className="pl-4">Received</TableHead>
							<TableHead>Type</TableHead>
							<TableHead>Status</TableHead>
							<TableHead>Player</TableHead>
							<TableHead className="pr-4">Event id</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{items.map((e) => (
							<TableRow key={e.id}>
								<TableCell className="pl-4 text-muted-foreground text-xs">
									<RelativeTime date={e.receivedAt} />
								</TableCell>
								<TableCell className="font-mono text-xs">{e.type}</TableCell>
								<TableCell className="text-xs">
									<Badge
										variant={
											e.status === "applied" ? "secondary" : "destructive"
										}
									>
										{e.code ?? e.status}
									</Badge>
									{e.clamped ? (
										<Badge className="ml-1" variant="outline">
											clamped
										</Badge>
									) : null}
									{e.gapSkipped ? (
										<Badge className="ml-1" variant="outline">
											gap
										</Badge>
									) : null}
								</TableCell>
								<TableCell className="font-mono text-xs">
									{e.steamId ?? "-"}
								</TableCell>
								<TableCell
									className="max-w-56 truncate pr-4 font-mono text-xs"
									title={e.message ?? undefined}
								>
									{e.eventId}
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
				<ListLoadMore query={events} />
			</ListState>
		</PanelCard>
	);
}
