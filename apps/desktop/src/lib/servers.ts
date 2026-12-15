// Server naming, the steam://connect target and favourite matching. Used by
// the Servers page, the Home page and the right-click menus; the Rust side
// (`connect_target` in src-tauri/src/launcher.rs) picks targets the same way.
import type { FavoriteServer, Server } from "./types";

const HOST_CHARS = /^[A-Za-z0-9.\-[\]:]+$/u;
const PORT = /^\+?\d+$/u;

/**
 * `host[:port]` that Steam can dial: an IPv4/IPv6 literal or DNS name, port
 * 1-65535 or none. Same rule as `validate_address` in launcher.rs.
 */
export function isValidHost(value: string): boolean {
	const address = value.trim();
	const colon = address.lastIndexOf(":");
	let host = address;
	if (colon >= 0) {
		host = address.slice(0, colon);
		const port = address.slice(colon + 1);
		const n = Number(port);
		if (!(PORT.test(port) && n > 0 && n <= 65_535)) {
			return false;
		}
	}
	return host.length > 0 && host.length <= 253 && HOST_CHARS.test(host);
}

/**
 * What `steam://connect/` dials: the alias when it is a dialable host, else
 * the address. The API sends display names ("titan.tf HK | MvM") as the
 * alias, which Steam can't dial.
 */
export function connectTarget(server: Pick<Server, "address" | "alias">) {
	const alias = server.alias.trim();
	return alias && isValidHost(alias) ? alias : server.address.trim();
}

/** Display name: the live hostname, else the alias, else the address. */
export function serverName(server: Server) {
	return (
		server.state?.hostname.trim() ||
		server.alias.trim() ||
		server.address.trim()
	);
}

/**
 * The saved favourite for this server: same server id, or saved under its
 * connect target, its address or (older builds) its alias.
 */
export function findFavorite(
	favorites: readonly FavoriteServer[],
	server: Server
): FavoriteServer | undefined {
	const target = connectTarget(server);
	return favorites.find(
		(f) =>
			(f.serverId && f.serverId === server.serverId) ||
			f.address === target ||
			f.address === server.address ||
			(server.alias !== "" && f.address === server.alias)
	);
}

export const isFavoriteIn = (
	favorites: readonly FavoriteServer[],
	server: Server
) => findFavorite(favorites, server) !== undefined;

/** The `toggle_favorite` arguments for a server. */
export const favoriteArgs = (server: Server) => ({
	address: connectTarget(server),
	name: serverName(server),
	serverId: server.serverId,
});
