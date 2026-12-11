"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { api } from "@/lib/api-client";

import { thumbnailsByMap } from "./modes";
import type { MapsResponse } from "./types";

/**
 * Staff thumbnails of every map (`GET /api/servers/maps?scope=all`), by map
 * name: the first choice for a server's cover. Until they load, or if they
 * fail, covers fall back to the mode's painting.
 */
export function useMapThumbnails(): ReadonlyMap<string, string> {
	const { data } = useQuery({
		queryFn: () => api.get<MapsResponse>("/api/servers/maps", { scope: "all" }),
		queryKey: ["servers", "maps", "all"],
		staleTime: 5 * 60_000,
	});
	return useMemo(() => thumbnailsByMap(data?.items ?? []), [data]);
}
