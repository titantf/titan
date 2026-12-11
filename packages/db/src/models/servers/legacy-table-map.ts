// Legacy MySQL table → servers collection map (read by @hype/migrate).
//
// SteamIDs: legacy columns hold Steam3 ("[U:1:x]", mostactive: Steam2) and are
// stored as SteamID64 strings (`steamId`) + an optional `userId` ref.
// Legacy unix timestamps (INT) become `Date`.
import type { LegacyTableEntry } from "../../lib/legacy-table-map";

export const serversLegacyTableMap = {
	commands: {
		collection: "server_commands",
		fields: {
			alias: "alias",
			command: "command",
			description: "description", // stored unescaped (legacy stored \' \" \r\n escapes)
			type: "category",
		},
		model: "ServerCommand",
		refs: {},
	},
	connect: {
		collection: "server_connects",
		fields: {
			date: "createdAt",
			id: "legacyId",
			ip: "ip",
			map: "map",
			server: "server",
			steamid: "steamId", // Steam3 → SteamID64; userId resolved via Profile.steamId
		},
		model: "ServerConnect",
		refs: { steamid: "User" },
	},
	disconnect: {
		collection: "server_disconnects",
		fields: {
			date: "createdAt",
			hostname: "hostname",
			id: "legacyId",
			ip: "ip",
			map: "map",
			name: "name",
			reason: "reason",
			server: "server",
			sessiontime: "sessionTime",
			steamid: "steamId", // Steam3 → SteamID64
		},
		model: "ServerDisconnect",
		refs: { steamid: "User" },
	},
	heartbeat_nodes: {
		collection: "game_servers",
		fields: {
			alias: "alias",
			country_id: "countryId",
			featured: "featured",
			flag_id: "flagId",
			host: "host",
			id: "legacyId",
			locked: "locked",
			node_id: "nodeId",
			region_id: "region",
			serverip: "address",
			tags: "tags", // csv → string[]
		},
		model: "GameServer",
		refs: {},
	},
	heartbeat_ping: {
		collection: "heartbeat_pings",
		fields: {
			bots: "bots",
			connecting: "connecting",
			current_wave: "currentWave",
			game_version: "gameVersion",
			hostname: "hostname",
			id: "legacyId",
			locked: "locked",
			map: "map",
			mission: "mission",
			players: "players",
			plugin_version: "pluginVersion",
			server_id: "serverId",
			slots: "slots",
			sm_version: "smVersion",
			status: "status",
			time: "time",
			total_waves: "totalWaves",
		},
		model: "HeartbeatPing",
		refs: { server_id: "GameServer" },
	},
	heartbeat_players: {
		collection: "heartbeat_players",
		fields: {
			class: "class",
			ping_id: "pingId",
			sessiontime: "sessionTime",
			steamid: "steamId", // Steam3 → SteamID64
			team: "team",
		},
		model: "HeartbeatPlayer",
		refs: { ping_id: "HeartbeatPing", steamid: "User" },
	},
	heartbeat_seed: {
		collection: "heartbeat_seeds",
		fields: {
			broadcasted: "broadcasted",
			id: "legacyId",
			server_id: "serverId",
			steamid: "steamId", // Steam3 → SteamID64
			time: "createdAt",
		},
		model: "HeartbeatSeed",
		refs: { server_id: "GameServer", steamid: "User" },
	},
	mostactive: {
		collection: "server_playtimes",
		fields: {
			steamid: "steamId", // Steam2 "STEAM_0:x:y" → SteamID64 (original string kept as legacyId)
			timeCT: "blu",
			timeSPE: "spectator",
			timeTT: "red",
			total: "total",
		},
		model: "ServerPlaytime",
		refs: { steamid: "User" },
	},
	newmaps: {
		collection: "new_maps",
		fields: { date: "addedAt", map: "map" },
		model: "NewMap",
		refs: {},
	},
	news: {
		collection: "server_news",
		fields: {
			date: "startsAt",
			description: "body", // html-entity decoded to plain text
			expire: "endsAt",
			id: "legacyId",
			link: "link",
			message: "title",
		},
		model: "ServerNews",
		refs: {},
	},
	rcon: {
		collection: "rcon_commands",
		fields: {
			command: "command",
			date: "createdAt",
			id: "legacyId",
			issued: "issued",
			issuer: "issuerSteamId", // Steam3 → SteamID64; literal 'website_job' → issuerJob
			response: "response",
			server_id: "serverId",
		},
		model: "RconCommand",
		refs: { issuer: "User", server_id: "GameServer" },
	},
	server_stat: {
		collection: "server_stats",
		fields: {
			bots: "bots",
			date: "date",
			ip: "ip", // 'All' / 'all' → "all"
			map: "map",
			name: "name",
			players: "players",
		},
		model: "ServerStat",
		refs: {},
	},
	updates: {
		collection: "game_versions",
		fields: {
			build: "build",
			build_name: "buildName",
			commit: "commit",
			id: "legacyId",
			major: "major",
			minor: "minor",
			required: "required",
			revision: "revision",
		},
		model: "GameVersion",
		refs: {},
	},
} as const satisfies Record<string, LegacyTableEntry>;
