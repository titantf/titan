// What a game server plays (titantf/titan#763, #425): the map pool staff gave
// it in the admin panel, shown once the server has read it. Shared by the
// API (which documents its routes with these schemas), web and native.
import { z } from "zod";

const WORKSHOP_ID_RE = /\.ugc\d+$/i;

/** A run of maps of one group, in play order. */
export const rotationGroupSchema = z.object({
	maps: z.array(z.string()),
	/** The UMC group players vote in ("Adventure Classics"); null: no group. */
	name: z.string().nullable(),
});
export type RotationGroup = z.infer<typeof rotationGroupSchema>;

export const serverRotationSchema = z.object({
	/** Groups in the order the pool lists them, each map once per group. */
	groups: z.array(rotationGroupSchema),
	/** The pool's name ("MvM pool"). */
	name: z.string(),
	serverId: z.string(),
});
export type ServerRotation = z.infer<typeof serverRotationSchema>;

/** GET /api/servers/rotations: every listed server that plays a pool. */
export const serverRotationsSchema = z.object({
	servers: z.array(serverRotationSchema),
});
export type ServerRotations = z.infer<typeof serverRotationsSchema>;

/** The playlist on a server row: its pool, and the group of the map on now. */
export const serverPlaylistSchema = z.object({
	/** Group of the current map; null when it has none or is not in the pool. */
	group: z.string().nullable(),
	/** Different maps in the rotation. */
	maps: z.number().int(),
	/** The pool's name. */
	name: z.string(),
});
export type ServerPlaylist = z.infer<typeof serverPlaylistSchema>;

/**
 * A map's own name: a server names a Workshop map with its folder and id
 * ("workshop/pl_x.ugc123" is "pl_x").
 */
export const bareMap = (map: string): string =>
	(map.split("/").pop() ?? map).replace(WORKSHOP_ID_RE, "");

/** Whether two names are the same map, whatever the case or folder. */
export const sameMap = (a: string, b: string): boolean =>
	bareMap(a).toLowerCase() === bareMap(b).toLowerCase();

/** Whether the rotation has `map`, whatever the case. */
export const rotationHas = (rotation: ServerRotation, map: string): boolean =>
	rotation.groups.some((group) =>
		group.maps.some((name) => sameMap(name, map))
	);

/** Different maps of a rotation. */
export const rotationMapCount = (rotation: ServerRotation): number =>
	new Set(
		rotation.groups.flatMap((group) => group.maps.map((m) => m.toLowerCase()))
	).size;

/** The playlist of a rotation while `map` is on. */
export function playlistOf(
	rotation: ServerRotation,
	map: string
): ServerPlaylist {
	const group = map
		? rotation.groups.find(
				(g) => g.name !== null && g.maps.some((name) => sameMap(name, map))
			)
		: undefined;
	return {
		group: group?.name ?? null,
		maps: rotationMapCount(rotation),
		name: rotation.name,
	};
}

/**
 * Pool entries (map + group, "" for none) as groups: a new run at each change,
 * each map once per run.
 */
export function groupEntries(
	entries: readonly { group: string; map: string }[]
): RotationGroup[] {
	const out: RotationGroup[] = [];
	let seen = new Set<string>();
	for (const { group, map } of entries) {
		const name = group || null;
		const key = map.toLowerCase();
		const last = out.at(-1);
		if (!last || last.name !== name) {
			out.push({ maps: [map], name });
			seen = new Set([key]);
		} else if (!seen.has(key)) {
			last.maps.push(map);
			seen.add(key);
		}
	}
	return out;
}
