"use client";

import type { MapCovers } from "@hype/contracts/maps";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

const NONE: ReadonlyMap<string, string> = new Map();

/**
 * Every map's picture from the maps database (`GET /api/maps/covers`), by
 * lower-case name. `ready` is false until it answered or failed, so a map is
 * not drawn with its mode's cover for a moment first.
 */
export function useMapCovers(enabled = true): {
	covers: ReadonlyMap<string, string>;
	ready: boolean;
} {
	const { data, isPending } = useQuery({
		enabled,
		// The Map itself is cached: many pictures on a page share one.
		queryFn: async (): Promise<ReadonlyMap<string, string>> =>
			new Map(
				Object.entries((await api.get<MapCovers>("/api/maps/covers")).covers)
			),
		queryKey: ["maps", "covers"],
		staleTime: 5 * 60_000,
	});
	return { covers: data ?? NONE, ready: !isPending };
}
