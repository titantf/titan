// Keeps the bot's slash commands in exactly one list on Discord.
//
// An application has one global command list and one list per server. Discord
// shows a server's members the global list plus that server's list, so the same
// commands in both appear twice. A PUT replaces only the list it is sent to and
// never clears the other one, so registering once globally and once with
// --guild leaves every command doubled in that server. This module therefore:
//   - global registration: replaces the global list, then empties every server
//     list of this application that still holds commands;
//   - server registration: refuses while the global list holds commands, unless
//     --clear-global asks to empty it first;
//   - check: only reads, and names every server where a command shows twice.
// Pure apart from the DiscordApi passed in, so tests run without Discord.

/** One application command as Discord returns it (only the fields used here). */
export interface RemoteCommand {
	name: string;
}

export class DiscordApiError extends Error {
	readonly code: number | undefined;
	readonly status: number;
	constructor(status: number, code: number | undefined, message: string) {
		super(message);
		this.name = "DiscordApiError";
		this.code = code;
		this.status = status;
	}
}

/** The few Discord REST calls registration needs. Paths start after /api/v10. */
export interface DiscordApi {
	get: (path: string) => Promise<unknown>;
	put: (path: string, body: unknown) => Promise<unknown>;
}

export interface SyncTarget {
	appId: string;
	clearGlobal: boolean;
	guildId: string | undefined;
}

export type SyncResult =
	| {
			/** Server lists emptied (global mode) or "global" (server mode with --clear-global). */
			cleared: { count: number; list: string }[];
			ok: true;
			registered: string[];
			scope: string;
			/** Servers whose command list this application may not read. */
			skipped: number;
	  }
	| { error: string; ok: false };

export interface CheckResult {
	/** Servers where at least one command is in both the global and the server list. */
	doubled: { guildId: string; names: string[] }[];
	global: string[];
	guilds: { guildId: string; names: string[] }[];
	skipped: number;
}

/** Discord: "Missing Access" / "Unknown Guild"; the application is not in that server. */
const NO_ACCESS_CODES = new Set([50_001, 10_004]);

const globalPath = (appId: string) => `/applications/${appId}/commands`;
const guildPath = (appId: string, guildId: string) =>
	`/applications/${appId}/guilds/${guildId}/commands`;

function names(list: unknown): string[] {
	return Array.isArray(list)
		? (list as RemoteCommand[]).map((c) => c.name)
		: [];
}

/** Every server the signed-in bot (or, for a client secret, the owner) is in. */
async function listGuildIds(api: DiscordApi): Promise<string[]> {
	const ids: string[] = [];
	let after = "0";
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: pages follow each other, and Discord rate-limits bursts
		const page = (await api.get(
			`/users/@me/guilds?limit=200&after=${after}`
		)) as { id: string }[];
		if (!Array.isArray(page) || page.length === 0) {
			return ids;
		}
		for (const g of page) {
			ids.push(g.id);
		}
		if (page.length < 200) {
			return ids;
		}
		after = page.at(-1)?.id ?? after;
	}
}

/** The server's list of this application, or undefined when it may not read it. */
async function readGuildList(
	api: DiscordApi,
	appId: string,
	guildId: string
): Promise<string[] | undefined> {
	try {
		return names(await api.get(guildPath(appId, guildId)));
	} catch (err) {
		if (
			err instanceof DiscordApiError &&
			(err.status === 403 ||
				err.status === 404 ||
				NO_ACCESS_CODES.has(err.code ?? 0))
		) {
			return undefined;
		}
		throw err;
	}
}

export async function syncCommands(
	api: DiscordApi,
	target: SyncTarget,
	commands: readonly unknown[]
): Promise<SyncResult> {
	const { appId, guildId } = target;

	if (guildId) {
		const global = names(await api.get(globalPath(appId)));
		if (global.length > 0 && !target.clearGlobal) {
			return {
				error: `The global list already holds ${global.length} commands (${global
					.map((n) => `/${n}`)
					.join(
						" "
					)}). Registering them in server ${guildId} too would show every command twice there. Register globally (no --guild), or add --clear-global to empty the global list first.`,
				ok: false,
			};
		}
		const cleared: { count: number; list: string }[] = [];
		if (global.length > 0) {
			await api.put(globalPath(appId), []);
			cleared.push({ count: global.length, list: "global" });
		}
		const registered = names(
			await api.put(guildPath(appId, guildId), commands)
		);
		return {
			cleared,
			ok: true,
			registered,
			scope: `server ${guildId}`,
			skipped: 0,
		};
	}

	const registered = names(await api.put(globalPath(appId), commands));
	const cleared: { count: number; list: string }[] = [];
	let skipped = 0;
	for (const id of await listGuildIds(api)) {
		// biome-ignore lint/performance/noAwaitInLoops: one server at a time, Discord rate-limits bursts
		const list = await readGuildList(api, appId, id);
		if (list === undefined) {
			skipped += 1;
			continue;
		}
		if (list.length > 0) {
			await api.put(guildPath(appId, id), []);
			cleared.push({ count: list.length, list: `server ${id}` });
		}
	}
	return { cleared, ok: true, registered, scope: "global", skipped };
}

/** Reads only: which commands are where, and where a command shows twice. */
export async function checkCommands(
	api: DiscordApi,
	appId: string,
	guildId?: string
): Promise<CheckResult> {
	const global = names(await api.get(globalPath(appId)));
	const ids = guildId ? [guildId] : await listGuildIds(api);
	const guilds: CheckResult["guilds"] = [];
	const doubled: CheckResult["doubled"] = [];
	let skipped = 0;
	for (const id of ids) {
		// biome-ignore lint/performance/noAwaitInLoops: one server at a time, Discord rate-limits bursts
		const list = await readGuildList(api, appId, id);
		if (list === undefined) {
			skipped += 1;
			continue;
		}
		if (list.length === 0) {
			continue;
		}
		guilds.push({ guildId: id, names: list });
		const both = list.filter((n) => global.includes(n));
		if (both.length > 0) {
			doubled.push({ guildId: id, names: both });
		}
	}
	return { doubled, global, guilds, skipped };
}
