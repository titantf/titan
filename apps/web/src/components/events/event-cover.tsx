"use client";

import { useQuery } from "@tanstack/react-query";
import type { ComponentProps } from "react";

import { coverOf } from "@/components/servers/modes";
import type { BrowserResponse } from "@/components/servers/types";
import { useMapThumbnails } from "@/components/servers/use-map-thumbnails";
import { api } from "@/lib/api-client";
import { mapSrc } from "@/lib/art-src";
import { serverBrowserKey } from "@/lib/live/query-keys";

import { EventBanner } from "./event-banner";
import type { EventItem } from "./types";
import { EVENT_PICTURE } from "./utils";

type CoverProps = Omit<ComponentProps<typeof EventBanner>, "event"> & {
	event: Pick<EventItem, "banner" | "id" | "live" | "serverIp" | "startAt">;
	/** Darkens a picture that is not the host's, for white text on it. */
	scrim?: boolean;
};

/**
 * The picture of an event: the host's banner, else the map its Titan server is
 * running now (#1148), else the picture every event without one shares. That
 * is also for an event that is over: the map its server runs today says
 * nothing about it.
 */
export function EventCover({ scrim = false, ...props }: CoverProps) {
	const { banner, live, serverIp, startAt } = props.event;
	const over = !live && new Date(startAt).getTime() < Date.now();
	if (banner) {
		return <EventBanner {...props} />;
	}
	return serverIp && !over ? (
		<MapCover {...props} scrim={scrim} />
	) : (
		<PictureCover {...props} picture={EVENT_PICTURE} scrim={scrim} />
	);
}

function PictureCover({
	children,
	event,
	picture,
	scrim,
	...props
}: CoverProps & { picture: string }) {
	return (
		<EventBanner {...props} event={{ banner: picture, id: event.id }}>
			{scrim && picture ? (
				<div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
			) : null}
			{children}
		</EventBanner>
	);
}

/** Asks for the servers and their pictures, so only events that need them do. */
function MapCover(props: CoverProps) {
	const { data } = useQuery({
		queryFn: () => api.get<BrowserResponse>("/api/servers"),
		queryKey: serverBrowserKey(""),
		staleTime: 60_000,
	});
	const thumbnails = useMapThumbnails();
	const server = data?.servers.find((s) => s.address === props.event.serverIp);
	const map = server?.state?.map ? coverOf(server, thumbnails) : null;
	// Nothing until the servers are here, so the picture is not swapped.
	const other = data ? EVENT_PICTURE : "";
	return <PictureCover {...props} picture={map ? mapSrc(map, 1024) : other} />;
}
