import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "cn";
import { LockIcon, PlayIcon, RefreshCwIcon, StarIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";

import { menuKeys, useContextMenu } from "../components/context-menu";
import { Dot, PageBody, PageHeader } from "../components/page";
import { PlusSupport } from "../components/plus-support";
import { serverMenuItems } from "../lib/element-menus";
import { serversEmptyText } from "../lib/empty-states";
import { useFavorites } from "../lib/favorites";
import { copyText } from "../lib/menu-target";
import { useCommand, useServers } from "../lib/queries";
import { connectTarget, isFavoriteIn, serverName } from "../lib/servers";
import { errorMessage } from "../lib/tauri";
import type { Server } from "../lib/types";

function playersLabel(server: Server) {
	if (!server.state) {
		return "offline";
	}
	return `${server.state.players}/${server.state.slots}`;
}

function ServerRow({
	favorite: fav,
	onConnect,
	onFavorite,
	server,
}: {
	favorite: boolean;
	onConnect: () => void;
	onFavorite: () => void;
	server: Server;
}) {
	const full = server.state
		? server.state.players >= server.state.slots
		: false;
	const menuFor = useContextMenu();
	const menuItems = () =>
		serverMenuItems(
			{ favorite: fav, live: server.live },
			{
				connect: onConnect,
				copyAddress: () => copyText(connectTarget(server), "Address copied"),
				toggleFavorite: onFavorite,
			}
		);
	return (
		<tr
			className="transition-colors hover:bg-tint"
			key={server.serverId}
			onContextMenu={menuFor(menuItems, serverName(server))}
			onKeyDown={menuKeys(menuItems)}
		>
			<td className="py-3 pl-4">
				<button
					aria-label={fav ? "Remove from favourites" : "Add to favourites"}
					aria-pressed={fav}
					className="text-muted-foreground hover:text-foreground"
					onClick={onFavorite}
					type="button"
				>
					<StarIcon
						className={cn(
							"size-4",
							fav && "fill-accent-yellow text-accent-yellow"
						)}
					/>
				</button>
			</td>
			<td className="max-w-0 py-3 pr-3">
				<div className="flex min-w-0 items-center gap-2">
					<Dot tone={server.live ? "ok" : "off"} />
					<span
						className="min-w-0 truncate font-semibold text-[15px]"
						data-part="server-name"
						title={serverName(server)}
					>
						{serverName(server)}
					</span>
					{server.state?.locked ? (
						<LockIcon className="size-3.5 shrink-0 text-muted-foreground" />
					) : null}
				</div>
				<div className="flex min-w-0 items-center gap-2 pl-4">
					<span
						className="selectable min-w-0 truncate font-mono text-muted-foreground text-xs"
						data-part="server-address"
					>
						{connectTarget(server)}
					</span>
					{server.featured ? (
						<span className="shrink-0 rounded-full bg-brand/15 px-2 py-px font-semibold text-[11px] text-brand-text">
							Featured
						</span>
					) : null}
				</div>
			</td>
			<td className="truncate py-3 pr-3 text-muted-foreground">
				{server.state?.mapName || server.state?.map || "-"}
			</td>
			<td className="hidden py-3 pr-3 text-muted-foreground min-[1100px]:table-cell">
				<span
					className="block truncate"
					title={server.regionName || server.region}
				>
					{server.regionName || server.region || "-"}
				</span>
				{server.host ? (
					<span className="block truncate text-xs" data-part="server-host">
						{server.host}
					</span>
				) : null}
			</td>
			<td className="py-3 pr-3 text-right font-display font-extrabold tabular-nums">
				{playersLabel(server)}
			</td>
			<td className="py-3 pr-4 text-right">
				<Button
					className={cn(
						"rounded-full",
						!full && "bg-brand text-brand-foreground hover:bg-brand/90"
					)}
					disabled={!server.live}
					onClick={onConnect}
					size="sm"
					variant={full ? "outline" : "default"}
				>
					<PlayIcon data-icon="inline-start" />
					{full ? "Full" : "Connect"}
				</Button>
			</td>
		</tr>
	);
}

/** One region (or All, or Favorites) as a tile with its players bar, like the website's. */
function RegionTile({
	active,
	children,
	label,
	onSelect,
	players,
	slots,
}: {
	active: boolean;
	children?: ReactNode;
	label: string;
	onSelect: () => void;
	players: number;
	slots: number;
}) {
	const fill = slots > 0 ? Math.min(100, (players / slots) * 100) : 0;
	return (
		<button
			aria-pressed={active}
			className={cn(
				"flex min-w-0 flex-col gap-2.5 rounded-2xl px-4 py-3 text-left transition-colors",
				active
					? "bg-brand/15 ring-2 ring-brand"
					: "bg-card hover:bg-tint-strong"
			)}
			onClick={onSelect}
			title={label}
			type="button"
		>
			<span className="flex items-center justify-between gap-2">
				<span className="flex min-w-0 items-center gap-1.5 font-semibold text-sm">
					{children}
					<span className="truncate">{label}</span>
				</span>
				<span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
					{players}/{slots}
				</span>
			</span>
			<span
				aria-hidden="true"
				className="block h-1 overflow-hidden rounded-full bg-tint-strong"
			>
				<span
					className="block h-full rounded-full bg-brand"
					style={{ width: `${Math.max(fill, 4)}%` }}
				/>
			</span>
		</button>
	);
}

const sumPlayers = (list: Server[]) =>
	list.reduce(
		(acc, s) => ({
			players: acc.players + (s.live ? (s.state?.players ?? 0) : 0),
			slots: acc.slots + (s.live ? (s.state?.slots ?? 0) : 0),
		}),
		{ players: 0, slots: 0 }
	);

export function ServersPage() {
	const servers = useServers();
	const { favorites, isFavorite, toggle } = useFavorites();
	const connect = useCommand("connect_server");
	const [region, setRegion] = useState("all");
	const [query, setQuery] = useState("");

	/** Region code to its display name (the code when the API has none). */
	const regions = useMemo(() => {
		const names = new Map<string, string>();
		for (const s of servers.data ?? []) {
			if (s.region && !names.get(s.region)) {
				names.set(s.region, s.regionName || s.region);
			}
		}
		return [...names].sort(([a], [b]) => a.localeCompare(b));
	}, [servers.data]);

	const list = useMemo(() => {
		const q = query.trim().toLowerCase();
		return (servers.data ?? [])
			.filter((s) => {
				if (region === "favorites") {
					return isFavoriteIn(favorites, s);
				}
				return region === "all" || s.region === region;
			})
			.filter(
				(s) =>
					!q ||
					[
						serverName(s),
						s.alias,
						s.address,
						s.state?.map ?? "",
						s.state?.mapName ?? "",
					].some((field) => field.toLowerCase().includes(q))
			)
			.sort(
				(a, b) =>
					Number(b.live) - Number(a.live) ||
					Number(isFavoriteIn(favorites, b)) -
						Number(isFavoriteIn(favorites, a)) ||
					(b.state?.players ?? 0) - (a.state?.players ?? 0)
			);
	}, [servers.data, region, query, favorites]);

	// An error with nothing cached shows only the alert, not an empty table.
	const showTable = !(servers.isPending || (servers.error && !servers.data));

	const totalPlayers = (servers.data ?? []).reduce(
		(s, x) => s + (x.state?.players ?? 0),
		0
	);

	return (
		<>
			<PageHeader
				actions={
					<>
						<Input
							aria-label="Search servers"
							className="w-56 rounded-full"
							onChange={(e) => setQuery(e.target.value)}
							placeholder="Search name or map"
							value={query}
						/>
						<Button
							className="rounded-full"
							disabled={servers.isFetching}
							onClick={() => servers.refetch()}
							variant="outline"
						>
							<RefreshCwIcon
								className={cn(servers.isFetching && "animate-spin")}
								data-icon="inline-start"
							/>
							Refresh
						</Button>
					</>
				}
				description={
					servers.data
						? `${servers.data.filter((s) => s.live).length} servers online · ${totalPlayers} players`
						: "Live Titan servers"
				}
				title="Servers"
			/>
			<PageBody className="space-y-4">
				<fieldset className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2.5">
					<legend className="sr-only">Region</legend>
					<RegionTile
						active={region === "all"}
						label="All"
						onSelect={() => setRegion("all")}
						{...sumPlayers(servers.data ?? [])}
					/>
					<RegionTile
						active={region === "favorites"}
						label="Favourites"
						onSelect={() => setRegion("favorites")}
						{...sumPlayers(
							(servers.data ?? []).filter((s) => isFavoriteIn(favorites, s))
						)}
					>
						<StarIcon className="size-3.5 fill-accent-yellow text-accent-yellow" />
					</RegionTile>
					{regions.map(([r, name]) => (
						<RegionTile
							active={region === r}
							key={r}
							label={name}
							onSelect={() => setRegion(r)}
							{...sumPlayers(
								(servers.data ?? []).filter((s) => s.region === r)
							)}
						/>
					))}
				</fieldset>
				{servers.error ? (
					<Alert role="alert" variant="destructive">
						<AlertTitle>Couldn't load servers</AlertTitle>
						<AlertDescription>{errorMessage(servers.error)}</AlertDescription>
					</Alert>
				) : null}
				{servers.isPending ? <Skeleton className="h-72" /> : null}
				{showTable ? (
					<div className="overflow-hidden rounded-2xl bg-card">
						<table className="w-full table-fixed text-sm">
							<thead className="text-left font-semibold text-[11px] text-muted-foreground uppercase tracking-[0.08em]">
								<tr>
									<th className="w-10 pt-3.5 pb-1 pl-4" />
									<th className="pt-3.5 pr-3 pb-1 font-semibold">Server</th>
									<th className="w-32 pt-3.5 pr-3 pb-1 font-semibold min-[1100px]:w-44">
										Map
									</th>
									<th className="hidden w-44 pt-3.5 pr-3 pb-1 font-semibold min-[1100px]:table-cell">
										Region
									</th>
									<th className="w-20 pt-3.5 pr-3 pb-1 text-right font-semibold">
										Players
									</th>
									<th className="w-28 pt-3.5 pr-4 pb-1">
										<span className="sr-only">Connect</span>
									</th>
								</tr>
							</thead>
							<tbody>
								{list.map((server) => (
									<ServerRow
										favorite={isFavorite(server)}
										key={server.serverId}
										onConnect={() =>
											connect.mutate({ address: connectTarget(server) })
										}
										onFavorite={() => toggle(server)}
										server={server}
									/>
								))}
								{list.length === 0 ? (
									<tr>
										<td
											className="py-10 text-center text-muted-foreground"
											colSpan={6}
										>
											{serversEmptyText({
												region,
												total: servers.data?.length ?? 0,
											})}
										</td>
									</tr>
								) : null}
							</tbody>
						</table>
					</div>
				) : null}
				<PlusSupport />
			</PageBody>
		</>
	);
}
