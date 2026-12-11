// Domain contract: server hop, part of the server-admin domain (ARCHITECTURE.md §15.2).
//
// Read endpoints behind the server token that feed the in-game hop menu
// (titan-hop: `!hop`, `!servers`, `!serverhop`) and its chat advert:
// - `GET /servers/hop` returns every enabled Titan server with its live state, a
//   per-request "you are here" flag for the calling server, the regions and
//   modes that have servers online and the server the advert should name
//   (ETag/304);
// - `GET /players/:steamId64/favorite-servers` returns the website favourites of a
//   player present on the calling server (private read).
// No events, no sections: nothing here writes.
import { z } from "zod";

import { ObjectIdString } from "../common";

/** The plugin refreshes its hop list at most this often (seconds). */
export const HOP_REFRESH_SECONDS = 15;

/** Server names are cut to this many characters. */
export const HOP_NAME_MAX = 64;

/** One server of the hop list. */
export const HopServer = z
	.object({
		/** `host[:port]` for `connect` / `redirect` (the alias when it is one). */
		address: z.string(),
		bots: z.number().int().min(0),
		/** Location code of the box (`SG`, `DE`, `VA`, ...), "" when unknown. */
		country: z.string(),
		/** Free slots for humans: slots minus players and connecting, never negative. */
		free: z.number().int().min(0),
		/** Online and no free slot left. */
		full: z.boolean(),
		/** The calling server itself. */
		here: z.boolean(),
		/** GameServer id. */
		id: ObjectIdString,
		/** Password protected (sv_password set or locked by staff). */
		locked: z.boolean(),
		/** Pretty map name (`Mannworks`), "" when offline. */
		map: z.string(),
		/** Mode titles (tags, else the map prefix's game mode, else "Other"). */
		modes: z.array(z.string()).min(1),
		/** Cleaned hostname (alias or `Server #<id>` while offline). */
		name: z.string().max(HOP_NAME_MAX),
		/** Heartbeat within the last 180 s. */
		online: z.boolean(),
		/** Human players (connecting players not included). */
		players: z.number().int().min(0),
		/** Region id (`SEA`, `EU`, `US`, `BR`, `UK`, `AU`, `RU`). */
		region: z.string(),
		regionName: z.string(),
		slots: z.number().int().min(0),
	})
	.strict();
export type HopServer = z.infer<typeof HopServer>;

/**
 * A partner network listed in the hop menu (Titan's MvM runs on Renown since
 * 30 Nov 2026). Configured on the website (one constant), so the plugin needs
 * no update when it changes; `address` is the partner's best open server right
 * now, or null when none is open (the menu then points to `website`).
 */
export const HopPartner = z
	.object({
		/** `host[:port]` to connect to, or null when no partner server is open. */
		address: z.string().nullable(),
		key: z.string(),
		/** Mode title it is listed under in By mode (`Mann vs. Machine`). */
		mode: z.string(),
		name: z.string(),
		players: z.number().int().min(0),
		slots: z.number().int().min(0),
		/** Short line for the confirm panel. */
		text: z.string(),
		/** Menu row (`Mann vs. Machine: play on Renown`). */
		title: z.string(),
		/** Site to visit when no server is open (`renown.tf`). */
		website: z.string(),
	})
	.strict();
export type HopPartner = z.infer<typeof HopPartner>;

/**
 * A region or mode group: servers online in it and their human players. A
 * mode group may hold only a partner (`servers` 0, the partner's players).
 */
export const HopGroup = z
	.object({
		/** Region id, or the mode title. */
		key: z.string(),
		name: z.string(),
		players: z.number().int().min(0),
		servers: z.number().int().min(0),
	})
	.strict();
export type HopGroup = z.infer<typeof HopGroup>;

/**
 * Body of `GET /servers/hop`. `servers` is in recommendation order: joinable servers
 * (online, not locked, not full, not the caller) first, the caller's region
 * before others, then most players, most free slots and name; then the
 * caller, then full or locked servers, then offline ones.
 */
export const ServerHopResponse = z
	.object({
		/** The server the chat advert names (busiest joinable other server with players), or null. */
		advert: ObjectIdString.nullable(),
		/** The caller's id when it is an enabled server, else null. */
		here: ObjectIdString.nullable(),
		/** Modes with servers online (or a partner), most players first. */
		modes: z.array(HopGroup),
		/** Partner networks, shown at the bottom of the menu and under their mode. */
		partners: z.array(HopPartner),
		/** Regions with servers online, the caller's region first, then the browser order. */
		regions: z.array(HopGroup),
		servers: z.array(HopServer),
	})
	.strict();
export type ServerHopResponse = z.infer<typeof ServerHopResponse>;

/** Body of `GET /players/:steamId64/favorite-servers` with enabled favourite servers, newest first. */
export const FavoriteServersResponse = z
	.object({ serverIds: z.array(ObjectIdString) })
	.strict();
export type FavoriteServersResponse = z.infer<typeof FavoriteServersResponse>;
