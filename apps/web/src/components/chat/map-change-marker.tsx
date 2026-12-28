"use client";

import type { ChatMapChange, ChatMapChangeServer } from "@hype/contracts/chat";
import { playedMapName } from "@hype/contracts/map-names";
import { Separator } from "@hype/ui/components/separator";
import { cn } from "@hype/ui/lib/utils";
import { MapIcon } from "lucide-react";
import type { BubbleSize } from "@/components/chat/message-bubbles";
import { announceJoin } from "@/components/servers/announce-join";
import { RelativeTime } from "@/components/site/relative-time";
import { mapSrc } from "@/lib/art-src";

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

/** The map's picture as a small round chip, else a map icon. */
function MapThumb({
	thumbnail,
	compact,
}: {
	thumbnail: ChatMapChange["thumbnail"];
	compact: boolean;
}) {
	const box = compact ? "size-4" : "size-5";
	if (!thumbnail) {
		return <MapIcon aria-hidden="true" className="size-3.5 shrink-0" />;
	}
	const tint =
		thumbnail.tint && HEX_COLOUR.test(thumbnail.tint) ? thumbnail.tint : null;
	return (
		// biome-ignore lint/performance/noImgElement: map pictures come from media.titan.tf and staff-pasted hosts
		<img
			alt=""
			className={cn("shrink-0 rounded-full bg-muted object-cover", box)}
			decoding="async"
			height={20}
			loading="lazy"
			src={mapSrc(thumbnail.url, 128)}
			style={tint ? { backgroundColor: tint } : undefined}
			width={20}
		/>
	);
}

/**
 * Where a new map started on the channel's server (or is about to, #1513): a
 * thin rule with the map, its mode and the time in a pill in the middle
 * (separator with a label).
 */
export function MapChangeMarker({
	change,
	size = "default",
}: {
	change: ChatMapChange;
	size?: BubbleSize;
}) {
	const compact = size === "compact";
	return (
		<div className="@container" data-slot="map-change">
			<div className="flex items-center gap-1 sm:gap-2">
				<Separator className="min-w-2 flex-1 sm:min-w-4" />
				<p
					className={cn(
						"flex min-w-0 max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-full border bg-background text-muted-foreground sm:max-w-[85%]",
						compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
					)}
					title={change.mode ? `${change.map} · ${change.mode}` : change.map}
				>
					<MapThumb compact={compact} thumbnail={change.thumbnail} />
					{change.phase === "changing" ? (
						<span className="shrink-0">Changing to</span>
					) : (
						<span className="sr-only">Map changed to</span>
					)}
					<span className="min-w-0 truncate font-medium text-foreground">
						{playedMapName(change.map)}
					</span>
					{/* A narrow thread keeps its room for the map's name. */}
					{change.mode ? (
						<span className="flex @max-md:hidden shrink-0 gap-1.5">
							<span aria-hidden="true">·</span>
							{change.mode}
						</span>
					) : null}
					<span aria-hidden="true" className="shrink-0">
						·
					</span>
					<RelativeTime className="shrink-0" date={change.at} withTitle />
				</p>
				<Separator className="min-w-2 flex-1 sm:min-w-4" />
			</div>
		</div>
	);
}

/**
 * A public server moved to a new map (global channel): a centred system line
 * like the join/leave lines, "<server> is changing to <map>" and then
 * "<server> changed map to <map>", with a link that joins the server in Team
 * Fortress 2.
 */
export function MapChangeLine({
	change,
	server,
}: {
	change: ChatMapChange;
	server: ChatMapChangeServer;
}) {
	return (
		<p
			className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center text-muted-foreground text-xs"
			data-slot="map-change-line"
		>
			<MapThumb compact thumbnail={change.thumbnail} />
			<span className="min-w-0 [overflow-wrap:anywhere]">
				<span className="font-medium text-foreground">{server.name}</span>{" "}
				{change.phase === "changing" ? "is changing to" : "changed map to"}{" "}
				<span
					className="font-medium text-foreground"
					title={change.mode ? `${change.map} · ${change.mode}` : change.map}
				>
					{playedMapName(change.map)}
				</span>
			</span>
			<span aria-hidden="true">·</span>
			<a
				className="rounded-sm px-1 py-0.5 font-medium text-brand-text underline-offset-2 hover:underline focus-visible:underline"
				href={server.connectUrl}
				onClick={announceJoin}
			>
				Connect<span className="sr-only"> to {server.name}</span>
			</a>
		</p>
	);
}
