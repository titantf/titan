"use client";

// "Servers" on the Loadout (#169): the preset a player switches to when they
// join a server. A server they leave alone uses their current preset.
import { serverPlaceCode } from "@hype/game-contract/server-places";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import {
	OptionSelect,
	type PickOption,
} from "@hype/ui/components/option-select";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Flag } from "@/components/core/flag";
import { matches } from "@/components/events/event-server-list";
import { modeOf } from "@/components/servers/modes";
import type { BrowserResponse, ServerView } from "@/components/servers/types";
import { serverName } from "@/components/servers/utils";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { serverBrowserKey } from "@/lib/live/query-keys";

import { presetTitle } from "./equip-words";
import { useLoadout, useSetServerPreset } from "./use-loadout";

const CURRENT = "current";

function ServerRow({
	onPick,
	options,
	preset,
	server,
}: {
	onPick: (preset: number | null) => void;
	options: readonly PickOption[];
	preset: number | undefined;
	server: ServerView;
}) {
	const name = serverName(server);
	return (
		<li className="flex items-center gap-3 py-2">
			<div className="min-w-0 flex-1">
				<p className="truncate font-semibold text-sm">{name}</p>
				<p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
					<Flag className="shrink-0" code={server.flagId || server.countryId} />
					<span className="truncate">
						{serverPlaceCode(server) || "-"} · {modeOf(server).label}
					</span>
				</p>
			</div>
			<div className="w-36 shrink-0">
				<OptionSelect
					aria-label={`Preset on ${name}`}
					onValueChange={(value) =>
						onPick(value === CURRENT ? null : Number(value))
					}
					options={options}
					value={preset === undefined ? CURRENT : String(preset)}
				/>
			</div>
		</li>
	);
}

/** Every server, up or down, and the preset it uses. */
export function ServerPresets() {
	const [text, setText] = useState("");
	const loadout = useLoadout().data;
	const tied = loadout?.serverPresets ?? {};
	const options = [
		{ label: "Current preset", value: CURRENT },
		...(loadout?.presets ?? []).map(({ id, name }) => ({
			label: presetTitle(name),
			value: String(id),
		})),
	];
	const save = useSetServerPreset();
	const query = useQuery({
		queryFn: () => api.get<BrowserResponse>("/api/servers"),
		queryKey: serverBrowserKey(""),
	});
	const servers = query.data?.servers ?? [];
	const shown = servers.filter((server) => matches(server, text.trim()));
	return (
		<QueryState
			empty={
				<p className="text-muted-foreground text-sm">No servers are listed.</p>
			}
			error={firstLoadError(query)}
			errorTitle="Couldn't load the servers"
			isEmpty={servers.length === 0}
			loading={query.isPending}
			onRetry={() => query.refetch()}
			skeleton={<SkeletonList className="h-12" count={5} />}
		>
			<div className="space-y-3">
				<Input
					aria-label="Find a server by name, region, mode or map"
					onChange={(e) => setText(e.target.value)}
					placeholder="Name, region, mode or map"
					type="search"
					value={text}
				/>
				{shown.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						No server matches that. Try a region, a mode or a map.
					</p>
				) : (
					<ul className="divide-y">
						{shown.map((server) => (
							<ServerRow
								key={server.serverId}
								onPick={(preset) =>
									save.mutate({ preset, serverId: server.serverId })
								}
								options={options}
								preset={tied[server.serverId]}
								server={server}
							/>
						))}
					</ul>
				)}
			</div>
		</QueryState>
	);
}

export function ServerPresetsDialog({
	onOpenChange,
	open,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Presets per server</DialogTitle>
					<DialogDescription>
						You switch to the preset you pick here when you join that server.
					</DialogDescription>
				</DialogHeader>
				<ServerPresets />
			</DialogContent>
		</Dialog>
	);
}
