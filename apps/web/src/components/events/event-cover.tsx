"use client";

import { useQuery } from "@tanstack/react-query";
import type { ComponentProps } from "react";

import { mapPicture } from "@/components/servers/map-pictures";
import type { BrowserResponse } from "@/components/servers/types";
import { useMapThumbnails } from "@/components/servers/use-map-thumbnails";
import { api } from "@/lib/api-client";
import { serverBrowserKey } from "@/lib/live/query-keys";

import { EventBanner } from "./event-banner";
import type { EventItem } from "./types";

type CoverProps = Omit<ComponentProps<typeof EventBanner>, "event"> & {
	event: Pick<EventItem, "banner" | "id" | "live" | "serverIp" | "startAt">;
	/** Darkens a map picture, for white text on it. */
	scrim?: boolean;
};

/**
 * The picture of an event: the host's banner, else the map its Titan server is
 * running now (#1148), else the event's own colours. An event that is over
 * keeps its colours: the map its server runs today says nothing about it.
 */
export function EventCover({ scrim = false, ...props }: CoverProps) {
	const { banner, live, serverIp, startAt } = props.event;
	const over = !live && new Date(startAt).getTime() < Date.now();
	return banner || !serverIp || over ? (
		<EventBanner {...props} />
	) : (
		<MapCover {...props} scrim={scrim} />
	);
}

/** Asks for the servers and their pictures, so only events that need them do. */
function MapCover({ children, event, scrim, ...props }: CoverProps) {
	const { data } = useQuery({
		queryFn: () => api.get<BrowserResponse>("/api/servers"),
		queryKey: serverBrowserKey(""),
		staleTime: 60_000,
	});
	const thumbnails = useMapThumbnails();
	const server = data?.servers.find((s) => s.address === event.serverIp);
	const map = server?.state?.map;
	const picture = map ? thumbnails.get(map) || mapPicture(map) : null;
	return (
		<EventBanner {...props} event={{ banner: picture ?? "", id: event.id }}>
			{scrim && picture ? (
				<div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
			) : null}
			{children}
		</EventBanner>
	);
}
