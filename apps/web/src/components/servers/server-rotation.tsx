"use client";

import {
	rotationMapCount,
	type ServerRotation,
	type ServerRotations,
	sameMap,
} from "@hype/contracts/server-rotation";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { RepeatIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { mapCover, mapPicture } from "./map-pictures";
import { MODES, modeCover, modeOf } from "./modes";
import {
	filterRotation,
	groupHas,
	mapHref,
	mapTimeLabel,
	prettyMap,
} from "./rotation-model";
import type { ServerView } from "./types";
import { useMapThumbnails } from "./use-map-thumbnails";
import { serverName } from "./utils";

/** A search box once a rotation has more maps than this. */
const SEARCH_FROM = 24;

/**
 * What every listed server plays (`GET /api/servers/rotations`), by server
 * id. Empty until it loads, or when it fails: rows then show no playlist.
 */
export function useRotations(): ReadonlyMap<string, ServerRotation> {
	const { data } = useQuery({
		queryFn: () => api.get<ServerRotations>("/api/servers/rotations"),
		queryKey: ["servers", "rotations"],
		staleTime: 30_000,
	});
	return useMemo(
		() => new Map((data?.servers ?? []).map((r) => [r.serverId, r])),
		[data]
	);
}

/** "12 min" since `since`, refreshed every 30 s; "" before mount. */
export function useTimeOnMap(since: string | null): string {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		if (!since) {
			return;
		}
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, [since]);
	return since && now !== null ? mapTimeLabel(since, now) : "";
}

/** " for 12 min" after the map's name; nothing while the start is unknown. */
export function TimeOnMap({ since }: { since: string | null }) {
	const label = useTimeOnMap(since);
	return label ? (
		<span suppressHydrationWarning title="Time on this map">
			{` for ${label}`}
		</span>
	) : null;
}

/** " · Next: Orange Transport", linked; nothing until the server says. */
export function NextMap({ map }: { map: string | null }) {
	if (!map) {
		return null;
	}
	return (
		<>
			{" · Next: "}
			<Link
				className="hover:text-foreground hover:underline"
				href={mapHref(map)}
			>
				{prettyMap(map)}
			</Link>
		</>
	);
}

function MapTile({
	map,
	src,
	mark,
}: {
	map: string;
	src: string;
	mark: "Now" | "Next" | null;
}) {
	return (
		<li className="min-w-0">
			<Link
				className="group block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href={mapHref(map)}
				title={map}
			>
				<span className="relative block">
					{/* biome-ignore lint/performance/noImgElement: map pictures live on media.titan.tf or a host staff choose */}
					<img
						alt=""
						className="aspect-video w-full rounded-md bg-muted object-cover"
						decoding="async"
						height={90}
						loading="lazy"
						src={src}
						width={160}
					/>
					{mark ? (
						<span
							className={cn(
								"absolute top-1.5 left-1.5 rounded px-1.5 py-0.5 font-semibold text-[10px] uppercase leading-none shadow-sm",
								mark === "Now"
									? "bg-success text-white"
									: "bg-background/90 text-foreground"
							)}
						>
							{mark}
						</span>
					) : null}
				</span>
				<span className="mt-1 block truncate text-xs group-hover:underline">
					{prettyMap(map)}
				</span>
			</Link>
		</li>
	);
}

/**
 * A server's rotation as map pictures, group by group in the pool's order,
 * each linking to its map's page; the map on now and the next one marked.
 * A search box for long rotations.
 */
export function RotationGrid({
	rotation,
	server,
}: {
	rotation: ServerRotation;
	server: Pick<ServerView, "tags" | "state">;
}) {
	const thumbnails = useMapThumbnails();
	const [query, setQuery] = useState("");
	const groups = filterRotation(rotation, query);
	const now = server.state?.map ?? null;
	const next = server.state?.nextMap ?? null;
	const fallback = modeOf(server).key;
	const pictureOf = (map: string) => {
		const lower = map.toLowerCase();
		const mode = MODES.find((m) => m.prefixes.some((p) => lower.startsWith(p)));
		return (
			mapCover(thumbnails, map) ||
			mapPicture(map) ||
			modeCover(mode?.key ?? fallback)
		);
	};
	const markOf = (map: string) => {
		if (now && sameMap(map, now)) {
			return "Now" as const;
		}
		return next && sameMap(map, next) ? ("Next" as const) : null;
	};
	const titled = rotation.groups.length > 1 || rotation.groups[0]?.name;
	return (
		<div className="space-y-4">
			{rotationMapCount(rotation) > SEARCH_FROM ? (
				<Input
					aria-label="Search the rotation"
					onChange={(e) => setQuery(e.target.value)}
					placeholder="Search maps or groups"
					type="search"
					value={query}
				/>
			) : null}
			{groups.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No map or group in this rotation matches “{query.trim()}”.
				</p>
			) : null}
			{groups.map((group) => (
				<section className="space-y-2" key={`${group.name}\n${group.maps[0]}`}>
					{titled ? (
						<h3 className="flex items-baseline gap-2 font-medium text-sm">
							{group.name ?? "Other maps"}
							<span className="font-normal text-muted-foreground text-xs">
								{countLabel(group.maps.length, "map")}
								{groupHas(group, now) ? " · playing now" : ""}
							</span>
						</h3>
					) : null}
					<ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
						{group.maps.map((map) => (
							<MapTile
								key={map}
								map={map}
								mark={markOf(map)}
								src={pictureOf(map)}
							/>
						))}
					</ul>
				</section>
			))}
		</div>
	);
}

/**
 * The playlist chip on a server row: the group of the map on now (else the
 * pool's name). It opens the rotation, a bottom drawer on a phone.
 */
export function PlaylistButton({
	server,
	rotation,
}: {
	server: ServerView;
	rotation: ServerRotation;
}) {
	const [open, setOpen] = useState(false);
	const label =
		server.playlist?.group ?? server.playlist?.name ?? rotation.name;
	const maps = rotationMapCount(rotation);
	return (
		<>
			<button
				aria-haspopup="dialog"
				className="inline-flex h-5 min-w-0 max-w-48 items-center gap-1 rounded-md bg-tint-strong px-1.5 font-medium text-[11px] text-muted-foreground leading-none outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => setOpen(true)}
				title={`${rotation.name}: ${countLabel(maps, "map")} in rotation`}
				type="button"
			>
				<RepeatIcon aria-hidden="true" className="size-3 shrink-0" />
				<span className="truncate">{label}</span>
			</button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent className="sm:max-w-3xl">
					<DialogHeader>
						<DialogTitle>{rotation.name}</DialogTitle>
						<DialogDescription>
							{countLabel(maps, "map")} in rotation on {serverName(server)}.
						</DialogDescription>
					</DialogHeader>
					{open ? <RotationGrid rotation={rotation} server={server} /> : null}
				</DialogContent>
			</Dialog>
		</>
	);
}
