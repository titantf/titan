"use client";

import { byText } from "@hype/contracts/list-options";
import type {
	MapPoolList,
	MapPoolSummary,
	PoolServer,
} from "@hype/contracts/staff-map-pools";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import {
	ChevronRightIcon,
	ListOrderedIcon,
	MapPlusIcon,
	PlusIcon,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
	ListTools,
	NoListMatch,
	useListTools,
} from "@/components/admin/kit/list-tools";
import {
	byNewest,
	type ListFilter,
	type ListSort,
} from "@/components/admin/kit/list-tools-rows";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel, PanelTitle } from "@/components/admin/kit/surface";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { MAP_ADDS_HREF } from "../map-adds/map-add-queries";
import { templateHref } from "../server-links";
import { PLACE_SORTS, placeText } from "../server-list-tools";
import { ServerPlaceName } from "../server-place-name";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { CreatePoolDialog } from "./create-pool-dialog";
import { poolHref, poolListQuery } from "./pool-queries";
import {
	type PlayedPool,
	playedPoolId,
	playedPools,
	serverState,
} from "./pool-server-state";

const LINK =
	"text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline";

const POOL_FILTERS: readonly ListFilter<PlayedPool>[] = [
	{ label: "In use", match: (p) => p.servers > 0, value: "used" },
	{ label: "Not in use", match: (p) => p.servers === 0, value: "unused" },
	{
		label: "Multi-Mod",
		match: (p) => p.type === "multimod",
		value: "multimod",
	},
];

const POOL_SORTS: readonly ListSort<PlayedPool>[] = [
	{ compare: byText((row) => row.name), label: "Name", value: "name" },
	{
		compare: (a, b) => byNewest(a.updatedAt, b.updatedAt),
		label: "Saved last",
		value: "saved",
	},
	{
		compare: (a, b) => b.mapCount - a.mapCount,
		label: "Most maps",
		value: "maps",
	},
];

const poolText = (pool: MapPoolSummary) => `${pool.name} ${pool.description}`;

const SERVER_FILTERS: readonly ListFilter<PoolServer>[] = [
	{ label: "With a pool", match: (s) => playedPoolId(s) !== null, value: "on" },
	{ label: "No pool", match: (s) => playedPoolId(s) === null, value: "off" },
];

function PoolCard({ pool }: { pool: PlayedPool }) {
	const { servers } = pool;
	return (
		<li>
			<Link
				className="flex items-center gap-3 rounded-xl bg-card p-4 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
				href={poolHref(pool.id)}
			>
				<div className="min-w-0 flex-1 space-y-1">
					<p className="break-words font-semibold">{pool.name}</p>
					{pool.description ? (
						<p className="line-clamp-2 text-muted-foreground text-sm">
							{pool.description}
						</p>
					) : null}
					<p className="text-muted-foreground text-sm tabular-nums">
						{pool.type === "multimod" ? "Multi-Mod, " : null}
						{countLabel(pool.mapCount, "map")}, version {pool.revision}
						{pool.updatedAt ? (
							<>
								, saved <RelativeTime date={pool.updatedAt} />
							</>
						) : null}
					</p>
				</div>
				<StatusPill tone={servers > 0 ? "good" : "neutral"}>
					{servers > 0 ? `On ${countLabel(servers, "server")}` : "Not in use"}
				</StatusPill>
				<ChevronRightIcon
					aria-hidden
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</Link>
		</li>
	);
}

function ServerRow({
	server,
	pool,
}: {
	server: PoolServer;
	pool: MapPoolSummary | undefined;
}) {
	const state = serverState(server, pool);
	return (
		<li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5 max-md:flex-col max-md:flex-nowrap max-md:items-start">
			<div className="min-w-0 max-w-full">
				<ServerPlaceName
					className="text-sm"
					note={server.enabled ? null : "switched off"}
					place={server}
				/>
				<p className="flex flex-wrap gap-x-2">
					{pool ? (
						<Link className={LINK} href={poolHref(pool.id)}>
							{pool.name}
						</Link>
					) : null}
					{server.template?.poolId ? (
						<Link className={LINK} href={templateHref(server.template.id)}>
							From template {server.template.name}
						</Link>
					) : null}
				</p>
			</div>
			<StatusPill tone={state.tone}>{state.label}</StatusPill>
		</li>
	);
}

function ServersPanel({ data }: { data: MapPoolList }) {
	const pools = new Map(data.items.map((pool) => [pool.id, pool]));
	const { shown, tools } = useListTools({
		filters: SERVER_FILTERS,
		prefix: "server-",
		rows: data.servers,
		sorts: PLACE_SORTS,
		textOf: (server) =>
			placeText(server, pools.get(playedPoolId(server) ?? "")?.name ?? ""),
	});
	return (
		<Panel aria-label="Servers">
			<PanelTitle
				hint="A server without a pool keeps the rotation file it has. A server template with a pool sets the pool of its servers."
				title="Servers"
			/>
			{data.servers.length > 0 ? (
				<>
					<div className="mt-3">
						<ListTools
							label="Search servers"
							placeholder="Name, address or country"
							tools={tools}
						/>
					</div>
					{shown.length === 0 ? (
						<NoListMatch noun="servers" tools={tools} />
					) : null}
					<ul className="mt-2">
						{shown.map((server) => (
							<ServerRow
								key={server.id}
								pool={pools.get(playedPoolId(server) ?? "")}
								server={server}
							/>
						))}
					</ul>
				</>
			) : (
				<p className="mt-3 text-muted-foreground text-sm">
					No game servers are registered.
				</p>
			)}
		</Panel>
	);
}

/** Every map pool, and which pool each game server plays. */
export function MapPoolsView({ canEdit }: { canEdit: boolean }) {
	const pools = useQuery(poolListQuery);
	const [creating, setCreating] = useState(false);
	const create = canEdit ? (
		<div className="flex flex-wrap items-center gap-2">
			<Button
				nativeButton={false}
				render={<Link href={MAP_ADDS_HREF} />}
				variant="outline"
			>
				<MapPlusIcon data-icon="inline-start" />
				Add maps
			</Button>
			<Button onClick={() => setCreating(true)}>
				<PlusIcon data-icon="inline-start" />
				New pool
			</Button>
		</div>
	) : null;
	const { data } = pools;
	const { shown, tools } = useListTools({
		filters: POOL_FILTERS,
		rows: data && playedPools(data),
		sorts: POOL_SORTS,
		textOf: poolText,
	});
	if (!data) {
		return pools.error ? (
			<LoadError
				error={pools.error}
				onRetry={() => pools.refetch()}
				title="Could not load the map pools"
			/>
		) : (
			<SkeletonRows className="h-24 rounded-xl" count={4} />
		);
	}
	return (
		<div className="space-y-5">
			{data.items.length > 0 ? (
				<>
					<PanelTitle
						actions={create}
						title={countLabel(data.items.length, "pool")}
					/>
					<ListTools
						label="Search map pools"
						placeholder="Name or description"
						tools={tools}
					/>
					{shown.length === 0 ? (
						<NoListMatch noun="map pools" tools={tools} />
					) : null}
					<ul aria-label="Map pools" className="space-y-2">
						{shown.map((pool) => (
							<PoolCard key={pool.id} pool={pool} />
						))}
					</ul>
				</>
			) : (
				<EmptyState
					action={create}
					hint={
						canEdit
							? "Start one from a server's rotation file, then pick the servers that play it."
							: "An admin makes the pools. Servers play their own rotation files until then."
					}
					icon={ListOrderedIcon}
					title="No map pools yet"
				/>
			)}
			<ServersPanel data={data} />
			{canEdit ? (
				<CreatePoolDialog onOpenChange={setCreating} open={creating} />
			) : null}
		</div>
	);
}
