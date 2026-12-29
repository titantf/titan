// Map changes in the chat thread (#802), shaped like the website's
// apps/web/src/components/chat/map-change-marker.tsx: in a server channel a
// thin rule with the map, its mode and the time in a pill; in Global a
// centred line "<server> changed map to <map>" with Connect ("is changing to"
// before the map starts, #1513).
import type { ChatMapChange, ChatMapChangeServer } from "@hype/contracts/chat";
import { playedMapName } from "@hype/contracts/map-names";
import { cn } from "cn";
import { MapIcon } from "lucide-react";
import { useState } from "react";

import { useIdleBlock } from "../lib/game-run";
import { useCommand } from "../lib/queries";
import { useTimeZone } from "../lib/time";
import { RelativeTime } from "./chat-bubbles";
import { Picture } from "./picture";

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const CONNECT_PREFIX = "steam://connect/";

const titleOf = (change: ChatMapChange) =>
	change.mode ? `${change.map} · ${change.mode}` : change.map;

/**
 * The map's picture as a small round chip; a map icon without one, or when it
 * does not load.
 */
function MapThumb({
	className,
	thumbnail,
}: {
	/** The picture's size. */
	className: string;
	thumbnail: ChatMapChange["thumbnail"];
}) {
	const [broken, setBroken] = useState(false);
	if (!thumbnail || broken) {
		return <MapIcon aria-hidden="true" className="size-3.5 shrink-0" />;
	}
	const { tint, url } = thumbnail;
	const backgroundColor = tint && HEX_COLOUR.test(tint) ? tint : undefined;
	return (
		<Picture
			alt=""
			className={cn("shrink-0 rounded-full bg-muted object-cover", className)}
			decoding="async"
			loading="lazy"
			onError={() => setBroken(true)}
			size={[20, 20]}
			src={url}
			style={{ backgroundColor }}
		/>
	);
}

/**
 * Where a new map started on the channel's server: a separator with a label.
 * It follows the thread's own width: in a narrow one the mode goes first,
 * then the rules and the picture, so the map name keeps its room.
 */
function MapChangeMarker({ change }: { change: ChatMapChange }) {
	const zone = useTimeZone();
	return (
		<li className="@container" data-slot="map-change">
			<div className="flex items-center justify-center gap-2">
				<span
					aria-hidden="true"
					className="@max-2xs:hidden h-px min-w-2 flex-1 bg-border"
				/>
				<p
					className="flex min-w-0 items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-muted-foreground text-xs"
					title={titleOf(change)}
				>
					<span className="@max-2xs:hidden shrink-0">
						<MapThumb className="size-5" thumbnail={change.thumbnail} />
					</span>
					{change.phase === "changing" ? (
						<span className="shrink-0">Changing to</span>
					) : (
						<span className="sr-only">Map changed to</span>
					)}
					<span className="min-w-0 truncate font-medium text-foreground">
						{playedMapName(change.map)}
					</span>
					{change.mode ? (
						<span className="flex @max-md:hidden shrink-0 gap-1.5">
							<span aria-hidden="true">·</span>
							{change.mode}
						</span>
					) : null}
					<span aria-hidden="true" className="shrink-0">
						·
					</span>
					<span className="shrink-0">
						<RelativeTime date={change.at} zone={zone} />
					</span>
				</p>
				<span
					aria-hidden="true"
					className="@max-2xs:hidden h-px min-w-2 flex-1 bg-border"
				/>
			</div>
		</li>
	);
}

/** A public server moved to a new map (Global), with a button that joins it. */
function MapChangeLine({
	change,
	server,
}: {
	change: ChatMapChange;
	server: ChatMapChangeServer;
}) {
	const connect = useCommand("connect_server");
	const blocked = useIdleBlock();
	const address = server.connectUrl.startsWith(CONNECT_PREFIX)
		? server.connectUrl.slice(CONNECT_PREFIX.length)
		: "";
	return (
		<li
			className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center text-muted-foreground text-xs"
			data-slot="map-change-line"
		>
			<MapThumb className="size-4" thumbnail={change.thumbnail} />
			<span className="min-w-0 [overflow-wrap:anywhere]">
				<span className="font-medium text-foreground">{server.name}</span>{" "}
				{change.phase === "changing" ? "is changing to" : "changed map to"}{" "}
				<span className="font-medium text-foreground" title={titleOf(change)}>
					{playedMapName(change.map)}
				</span>
			</span>
			{address ? (
				<>
					<span aria-hidden="true">·</span>
					<button
						className="rounded-sm px-1 py-0.5 font-medium text-brand-text underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
						disabled={connect.isPending || Boolean(blocked)}
						onClick={() => connect.mutate({ address })}
						title={blocked}
						type="button"
					>
						Connect<span className="sr-only"> to {server.name}</span>
					</button>
				</>
			) : null}
		</li>
	);
}

/** One map change row: a line with the server in Global, else a marker. */
export function MapChangeRow({ change }: { change: ChatMapChange }) {
	return change.server ? (
		<MapChangeLine change={change} server={change.server} />
	) : (
		<MapChangeMarker change={change} />
	);
}
