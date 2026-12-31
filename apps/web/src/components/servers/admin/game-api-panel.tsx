"use client";

import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { FilterReset } from "@/components/admin/kit/controls";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { api } from "@/lib/api-client";

import { ANY, AnySelect } from "./game-api/any-select";
import { EVENT_VIEW, eventInput } from "./game-api/event-view";
import { EventsCard } from "./game-api/events-card";
import { SyncCard, useServerSync } from "./game-api/sync-card";
import { type RegistryServer, serverTitle } from "./game-api/types";

// Staff view of the game API v1 (`/api/game/v1/admin/*`, docs/game/ARCHITECTURE.md §8).

/**
 * Pick a server (or all): its sync status, then the event audit. The server
 * (`?server=`) and the filters of the audit are in the address, so a reload,
 * Back and a shared link keep them. The audit waits for the saved filters and
 * the sync status above it: it would jump down, and read the wrong list first.
 */
export function GameApiPanel() {
	const servers = useQuery({
		queryFn: () =>
			api.get<{ items: RegistryServer[] }>("/api/servers/admin/registry"),
		queryKey: ["servers", "admin", "registry"],
	});
	const [view, setView, { ready }] = useUrlFilters(EVENT_VIEW, IN_PLACE);
	const { serverId } = eventInput(view);
	const sync = useServerSync(serverId ?? null);
	// Once shown it stays, also while a server picked later is read.
	const [isSettled, setSettled] = useState(false);
	if (!isSettled && ready && !(serverId && sync.isPending)) {
		setSettled(true);
	}
	const items = servers.data?.items ?? [];
	const server = items.find((s) => s.id === serverId);
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-muted-foreground text-sm">Server</span>
				<AnySelect
					anyLabel="All servers"
					className="w-72 max-w-full"
					label="Server"
					onChange={(next) => setView({ server: next })}
					options={items.map((s) => ({
						label: serverTitle(s),
						value: s.id,
					}))}
					value={serverId ?? ANY}
				/>
				<FilterReset />
				{servers.error ? (
					<Button onClick={() => servers.refetch()} size="sm" variant="ghost">
						Couldn't load servers, retry
					</Button>
				) : null}
			</div>
			{serverId ? (
				<SyncCard
					name={server ? serverTitle(server) : undefined}
					serverId={serverId}
				/>
			) : null}
			{isSettled ? <EventsCard onView={setView} view={view} /> : null}
		</div>
	);
}
