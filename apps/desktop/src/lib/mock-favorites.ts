// Browser mock of the server list, connect and favourites
// (src-tauri/src/launcher.rs, favorites.rs), split out of mock.ts.
// Scenarios: `servers-error`, `no-servers`.
import { mockServers } from "./mock-servers";
import { isValidHost } from "./servers";
import type { Commands, Settings } from "./types";

type ServerCommands = {
	[K in "connect_server" | "list_servers" | "toggle_favorite"]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"];
};

export function createFavoritesMock(
	scenarios: ReadonlySet<string>,
	fail: (code: string, message: string) => Error,
	settings: Settings
) {
	/** `validate_address` in launcher.rs: refuses what Steam can't dial. */
	const checkAddress = (address: string) => {
		if (!isValidHost(address)) {
			throw fail(
				"INVALID",
				`invalid input: invalid server address ${address.trim()}`
			);
		}
	};

	const commands: ServerCommands = {
		connect_server: ({ address }) => {
			checkAddress(address);
			return null;
		},
		list_servers: () => {
			if (scenarios.has("servers-error")) {
				throw fail(
					"NETWORK",
					"network error: error sending request for url (https://titan.tf/api/servers)"
				);
			}
			return scenarios.has("no-servers") ? [] : mockServers;
		},
		// Same matching as `favorites::toggle` (server id or address).
		toggle_favorite: ({ address, name, serverId = "" }) => {
			checkAddress(address);
			const i = settings.favorites.findIndex(
				(f) => (serverId && f.serverId === serverId) || f.address === address
			);
			if (i >= 0) {
				settings.favorites.splice(i, 1);
			} else {
				settings.favorites.push({ address, name, serverId });
			}
			return settings.favorites;
		},
	};
	return { commands };
}
