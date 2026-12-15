// Browser mock of `list_servers` (src-tauri/src/launcher.rs), split out of
// mock.ts. Same shape as the live /api/servers payload after the launcher
// maps it: `region` is the API's region code, `regionName` the title of its
// `region-<code>` section and `host` who runs the machine, as the API says.
// Addresses are from the documentation range (RFC 5737), not real servers.
import type { Server } from "./types";

const SEA = ["SEA", "Southeast Asia (Singapore)", "Azure", "HK"] as const;

// `alias` is what the API sends: a display name now (sea1, like the live
// "titan.tf HK | MvM"), a host on older servers (sea3), or empty. The name
// shown is the live `state.hostname`.
const aliases: Record<number, string> = {
	0: "titan.tf SEA | MvM",
	2: "sea3.titan.tf:27015",
};
const rows = [
	["sea1", "Titan SEA #1 — MvM", "mvm_coaltown", "Coal Town", 6, 6],
	["sea2", "Titan SEA #2 — Payload", "pl_upward", "Upward", 18, 24],
	["sea3", "Titan SEA #3 — MvM", "mvm_rottenburg", "Rottenburg", 4, 6],
	["sea4", "Titan SEA #4 — Chill Zone", "ctf_2fort", "2Fort", 21, 32],
	["sea5", "Titan SEA #5", "koth_harvest_final", "Harvest", 0, 24],
	["sea6", "Titan SEA #6", "", "", 0, 24],
] as const;

export const mockServers: Server[] = rows.map(
	([id, hostname, map, mapName, players, slots], i) => ({
		address: `203.0.113.${10 + i}:27015`,
		alias: aliases[i] ?? "",
		countryId: SEA[3],
		featured: i === 0,
		host: SEA[2],
		id: `#${i + 1}`,
		live: Boolean(map),
		region: SEA[0],
		regionName: SEA[1],
		serverId: id,
		state: map
			? {
					bots: 0,
					hostname,
					locked: false,
					map,
					mapName,
					players,
					slots,
					status: "",
				}
			: null,
		tags: [],
	})
);
