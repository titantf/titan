"use client";

import { rotationMapCount } from "@hype/contracts/server-rotation-rules";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import Link from "next/link";
import { mapHref, prettyMap } from "@/components/servers/rotation-model";
import { countLabel } from "@/lib/format";
import { RotationGrid, useRotations, useTimeOnMap } from "./server-rotation";
import type { ServerView } from "./types";

function Slot({
	label,
	children,
}: {
	label: string;
	children: React.ReactNode;
}) {
	return (
		<div className="min-w-0 space-y-0.5">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="wrap-anywhere text-sm">{children}</dd>
		</div>
	);
}

/**
 * The server page's "Now and next" (titantf/titan#763): the map on now and
 * for how long, the next map once the server names it, the playlist, and
 * the whole rotation as map pictures. Nothing for an offline server.
 */
export function NowAndNext({ server }: { server: ServerView }) {
	const rotation = useRotations().get(server.serverId);
	const s = server.state;
	const time = useTimeOnMap(s?.mapSince ?? null);
	if (!s) {
		return null;
	}
	const { playlist } = server;
	return (
		<Card>
			<CardHeader>
				<CardTitle className="text-sm">
					<h2>Now and next</h2>
				</CardTitle>
			</CardHeader>
			<CardContent className="space-y-5">
				<dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
					<Slot label="Now">
						<Link className="font-medium hover:underline" href={mapHref(s.map)}>
							{s.mapName}
						</Link>
						{time ? (
							<span
								className="text-muted-foreground"
								suppressHydrationWarning
							>{` for ${time}`}</span>
						) : null}
					</Slot>
					<Slot label="Next">
						{s.nextMap ? (
							<Link
								className="font-medium hover:underline"
								href={mapHref(s.nextMap)}
							>
								{prettyMap(s.nextMap)}
							</Link>
						) : (
							<span className="text-muted-foreground">Not known yet</span>
						)}
					</Slot>
					{playlist ? (
						<Slot label="Playlist">
							<span className="font-medium">
								{playlist.group ?? playlist.name}
							</span>
							<span className="text-muted-foreground">
								{playlist.group ? ` · ${playlist.name}` : ""} ·{" "}
								{countLabel(playlist.maps, "map")}
							</span>
						</Slot>
					) : null}
				</dl>
				{rotation ? (
					<section aria-label="Rotation" className="space-y-2">
						<h3 className="font-medium text-sm">
							Rotation{" "}
							<span className="font-normal text-muted-foreground text-xs">
								{countLabel(rotationMapCount(rotation), "map")}
							</span>
						</h3>
						<div className="max-h-[36rem] overflow-y-auto overscroll-contain pr-1">
							<RotationGrid rotation={rotation} server={server} />
						</div>
					</section>
				) : null}
			</CardContent>
		</Card>
	);
}
