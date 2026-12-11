"use client";

import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "@/lib/api-client";

import { ANY, AnySelect } from "./game-api/any-select";
import { EventsCard } from "./game-api/events-card";
import { SyncCard } from "./game-api/sync-card";
import type { RegistryServer } from "./game-api/types";

// Staff view of the game API v1 (`/api/game/v1/admin/*`, docs/game/ARCHITECTURE.md §8).

/** Pick a server (or all): its sync status, then the event audit. */
export function GameApiPanel() {
	const servers = useQuery({
		queryFn: () =>
			api.get<{ items: RegistryServer[] }>("/api/servers/admin/registry"),
		queryKey: ["servers", "admin", "registry"],
	});
	const [serverId, setServerId] = useState<string>(ANY);
	const selected = serverId === ANY ? null : serverId;
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-muted-foreground text-sm">Server</span>
				<AnySelect
					anyLabel="All servers"
					className="w-72"
					label="Server"
					onChange={setServerId}
					options={(servers.data?.items ?? []).map((s) => ({
						label: s.label || s.address,
						value: s.id,
					}))}
					value={serverId}
				/>
				{servers.error ? (
					<Button onClick={() => servers.refetch()} size="sm" variant="ghost">
						Couldn't load servers, retry
					</Button>
				) : null}
			</div>
			{selected ? <SyncCard serverId={selected} /> : null}
			<EventsCard serverId={selected} />
		</div>
	);
}
