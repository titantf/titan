// What the Global channel calls a game server (titantf/titan#1353): the place
// code and name the site, launcher, Discord and the game show (#1138),
// "[HK] x1000", never the server's address. A line keeps the name its server
// had when it was sent; a line stored with only an address (a registry row
// without an alias) or with no name takes the name the registry knows for
// its channel now, so old lines and newly added servers read the same.
import { cleanServerName } from "@hype/contracts/server-name";
import { GLOBAL_CHAT_CHANNEL } from "@hype/db";

import {
	type ChatServerDirectory,
	type ChatServerName,
	chatServerDirectory,
} from "./servers";

export type ChatServerNames = ReadonlyMap<string, ChatServerName>;

/** "host:port" (IPv4, [IPv6] or DNS) or a bare IPv4: an address, not a name. */
const ADDRESS_RE =
	/^(?:(?:\[[0-9a-f:.]+\]|[a-z0-9-]+(?:\.[a-z0-9-]+)*):\d{1,5}|\d{1,3}(?:\.\d{1,3}){3})$/i;

export const isServerAddress = (value: string): boolean =>
	ADDRESS_RE.test(value.trim());

/** Stored names that say nothing about the server. */
const NO_NAME = new Set(["", "global", "unknown", "web"]);

/** A stored or registry name worth showing ("" for an address or a placeholder). */
const usable = (name: string | null | undefined): string => {
	const plain = (name ?? "").trim();
	return NO_NAME.has(plain.toLowerCase()) || isServerAddress(plain)
		? ""
		: plain;
};

/** The network's own name in front ("Titan.TF SG x1000"); Global always dropped it. */
const NETWORK_WORD_RE = /^\s*(?:titan|winner)\.tf\s+/i;
/** A place code right after the network's name ("titan.tf HK | x1000", "Titan.TF [SG] | MvM"). */
const HOST_PLACE_RE = /^\s*(?:titan|winner)\.tf\s+\[?([a-z]{2,3})\]?(?!\w)/i;

/** The place code in front of a server label ("[DE] MvM x1000"). */
const LABEL_PLACE_RE = /^\[([A-Z]{2,3})\] /;

/** The place code a hostname carries ("" when none; codes are upper case). */
export function hostnamePlace(hostname: string): string {
	const code = HOST_PLACE_RE.exec(hostname)?.[1] ?? "";
	return code === code.toUpperCase() ? code : "";
}

/** The server's own name: no network name, no decoration, no leading place code. */
function ownName(hostname: string, place: string): string {
	const plain = cleanServerName(hostname);
	const name = plain.replace(NETWORK_WORD_RE, "").trim();
	if (!place) {
		return name;
	}
	const lead = new RegExp(`^\\[?${place}\\]?(?:\\s*[|-]\\s*|\\s+)`);
	return name.replace(lead, "").trim() || name;
}

/**
 * The label of one server in Global: `stored` is the name saved with the
 * line, `server` what the registry knows for the line's channel (if any).
 */
export function serverLabel(
	server: ChatServerName | undefined,
	stored?: string | null
): string {
	const own = usable(stored);
	const place = server?.place || (own ? hostnamePlace(own) : "");
	const current = server ? usable(server.hostname) || usable(server.alias) : "";
	const name =
		(own && ownName(own, place)) || (current && ownName(current, place));
	if (!name) {
		return place ? `[${place}] Server` : "Server";
	}
	return place ? `[${place}] ${name}` : name;
}

/** What a line from the Discord chat channel stores and shows as its server (#194). */
export const DISCORD_SERVER = "Discord";

/**
 * The server label of a stored line in Global: website lines say "Global",
 * lines from Discord say so.
 */
export const globalLineServer = (
	names: ChatServerNames,
	row: { channel: string; serverName?: string | null }
): string => {
	if (row.channel !== GLOBAL_CHAT_CHANNEL) {
		return serverLabel(names.get(row.channel), row.serverName);
	}
	return row.serverName === DISCORD_SERVER ? DISCORD_SERVER : "Global";
};

/**
 * The same label as the game servers print it before a relayed line:
 * "[DE] Machine Attacks" reads "DE - Machine Attacks", the way the server
 * names itself from its hostname (titantf/titan#813).
 */
export const gameServerTag = (label: string): string =>
	label.replace(LABEL_PLACE_RE, "$1 - ");

/** Registry names are read at most this often. */
const NAMES_TTL_MS = 30_000;

let cache: {
	at: number;
	directory: ChatServerDirectory;
	names: Promise<ChatServerNames>;
} | null = null;

function byAddress(rows: readonly ChatServerName[]): ChatServerNames {
	const names = new Map<string, ChatServerName>();
	for (const row of rows) {
		const seen = names.get(row.ip);
		// Two rows on one address: the one that has been heard from wins.
		if (!seen || (!seen.hostname && row.hostname)) {
			names.set(row.ip, row);
		}
	}
	return names;
}

/** The registry's names (none when it cannot be read: stored names show). */
async function loadNames(
	directory: ChatServerDirectory
): Promise<ChatServerNames> {
	try {
		return byAddress((await directory.serverNames?.()) ?? []);
	} catch {
		return new Map<string, ChatServerName>();
	}
}

/** Every registered server by channel id, cached for a short while. */
export function chatServerNames(now = Date.now()): Promise<ChatServerNames> {
	const directory = chatServerDirectory();
	if (
		!cache ||
		cache.directory !== directory ||
		now - cache.at > NAMES_TTL_MS
	) {
		cache = { at: now, directory, names: loadNames(directory) };
	}
	return cache.names;
}

/** Forget the cached registry names (tests). */
export function clearChatServerNames(): void {
	cache = null;
}

/**
 * A server's name as something else saved it (a find, a kept weapon). A server
 * without an alias was saved by its address: it reads as what the registry
 * calls it now, and as "" when nobody knows (#2873).
 */
export const savedServerName = (
	names: ChatServerNames,
	saved: string | null | undefined
): string => {
	const server = names.get(saved ?? "");
	return usable(saved) || usable(server?.hostname) || usable(server?.alias);
};

/**
 * The name a new game line stores: the server's registry name, else its live
 * hostname, never only its address.
 */
export async function storedServerName(
	address: string,
	name: string
): Promise<string> {
	if (usable(name)) {
		return name;
	}
	const server = (await chatServerNames()).get(address);
	return usable(server?.hostname) || usable(server?.alias) || name;
}
