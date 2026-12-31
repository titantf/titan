// Keeps the roles of linked players in the community server (level, Titan+,
// donor, season rank). The backend says which members are due and which roles
// each should have; this part reads the member from Discord, adds and removes
// only what differs, and reports back. It never touches a role the backend
// does not name as managed. It also makes the roles of the Maniac titles when
// the backend asks for them (./maniac-roles.ts). Each change is logged by the
// role's name only ("added \"Titan Plus\""): no user id, role id or token is
// ever logged.
import type { BackendPost } from "./backend-post";
import { createManiacRoles } from "./maniac-roles";

const DISCORD_API = "https://discord.com/api/v10";
const TIMEOUT_MS = 10_000;
const SNOWFLAKE = /^\d{15,22}$/;
/** This many failures in a row end a round: Discord or the backend is down. */
const MAX_FAILURES = 3;
/** Shown in the server's audit log next to each change. */
const AUDIT_REASON = "titan.tf: roles of linked players";
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const TOO_MANY = 429;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface RoleSyncDeps {
	apiBase?: string;
	backend: BackendPost;
	botToken: string;
	fetch?: FetchLike;
	guildId: string;
	log: (line: string) => void;
	now?: () => number;
}

export interface RoleSync {
	/** Asks for the members that are due and puts their roles right. Never throws. */
	pass: () => Promise<void>;
}

interface Member {
	discordId: string;
	roles: string[];
}

interface Report {
	discordId: string;
	held: number;
	outcome: "absent" | "failed" | "ok";
	/** Their Discord name now, for the profile that shows it. */
	username?: string;
}

/** Discord asks for a pause: the round ends at once. */
class RateLimited extends Error {}

const idsOf = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter(
				(id): id is string => typeof id === "string" && SNOWFLAKE.test(id)
			)
		: [];

const membersOf = (value: unknown): Member[] =>
	Array.isArray(value)
		? value.flatMap((row: { discordId?: unknown; roles?: unknown } | null) => {
				const [discordId] = idsOf([row?.discordId]);
				// A row without a role list is skipped: no list is not "no roles".
				return discordId && Array.isArray(row?.roles)
					? [{ discordId, roles: idsOf(row.roles) }]
					: [];
			})
		: [];

export function createRoleSync(deps: RoleSyncDeps): RoleSync {
	const apiBase = deps.apiBase ?? DISCORD_API;
	const fetchImpl: FetchLike = deps.fetch ?? fetch;
	/** The last problem logged, so an outage is one line and not one a minute. */
	let problem = "";
	/** The server's role names, read at the first change of a round. */
	let names: Promise<Map<string, string>> | null = null;

	function say(line: string): void {
		if (line !== problem) {
			problem = line;
			deps.log(`presence: roles: ${line}`);
		}
	}

	/** Discord's answer; throws unless it is a success or a plain refusal. */
	async function discord(
		method: string,
		path: string,
		body?: unknown
	): Promise<Response> {
		const res = await fetchImpl(`${apiBase}/guilds/${deps.guildId}${path}`, {
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
			headers: {
				...(body === undefined ? {} : { "Content-Type": "application/json" }),
				Authorization: `Bot ${deps.botToken}`,
				"X-Audit-Log-Reason": encodeURIComponent(AUDIT_REASON),
			},
			method,
			redirect: "error",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (res.ok || res.status === FORBIDDEN || res.status === NOT_FOUND) {
			return res;
		}
		await res.body?.cancel();
		const message = `discord answered ${res.status}`;
		throw res.status === TOO_MANY
			? new RateLimited(message)
			: new Error(message);
	}

	const maniacRoles = createManiacRoles({
		backend: deps.backend,
		discord,
		guildId: deps.guildId,
		log: deps.log,
		now: deps.now,
	});

	/** Makes the Maniac roles that are missing. A failure waits an hour. */
	async function makeRoles(asked: unknown): Promise<void> {
		try {
			await maniacRoles(asked);
		} catch (err) {
			if (err instanceof RateLimited) {
				throw err;
			}
			// The members still get their other roles.
			say(`Maniac roles: ${err instanceof Error ? err.message : "error"}`);
		}
	}

	/** The server's role names by id, for the log. Never throws. */
	async function loadNames(): Promise<Map<string, string>> {
		const map = new Map<string, string>();
		try {
			const res = await discord("GET", "/roles");
			const rows: unknown = res.ok ? await res.json() : [];
			if (!res.ok) {
				await res.body?.cancel();
			}
			for (const row of Array.isArray(rows) ? rows : []) {
				const { id, name } = (row ?? {}) as { id?: unknown; name?: unknown };
				if (typeof id === "string" && typeof name === "string") {
					map.set(id, name.slice(0, 100));
				}
			}
		} catch {
			// Without names a change is logged as "a managed role".
		}
		return map;
	}

	/** A role's name for the log, quoted. */
	async function nameOf(id: string): Promise<string> {
		names ??= loadNames();
		const name = (await names).get(id);
		return name ? JSON.stringify(name) : "a managed role";
	}

	/**
	 * Makes each change in turn and logs it by the role's name. `has` follows
	 * what Discord took. Returns true when Discord refused one.
	 */
	async function apply(
		discordId: string,
		changes: readonly (readonly ["DELETE" | "PUT", string])[],
		has: Set<string>
	): Promise<boolean> {
		let refused = false;
		for (const [method, id] of changes) {
			// One change at a time, the way Discord wants them.
			// biome-ignore lint/performance/noAwaitInLoops: see above
			const done = await discord(method, `/members/${discordId}/roles/${id}`);
			await done.body?.cancel();
			if (done.ok) {
				if (method === "PUT") {
					has.add(id);
				} else {
					has.delete(id);
				}
				// Every change, not deduplicated like the problems.
				const what = method === "PUT" ? "added" : "removed";
				deps.log(`presence: roles: ${what} ${await nameOf(id)}`);
			} else {
				refused = true;
			}
		}
		return refused;
	}

	/** Makes the member's managed roles equal to `roles`. */
	async function settle(
		{ discordId, roles }: Member,
		managed: ReadonlySet<string>
	): Promise<Report> {
		const res = await discord("GET", `/members/${discordId}`);
		if (!res.ok) {
			await res.body?.cancel();
			const absent = res.status === NOT_FOUND;
			if (!absent) {
				say("the bot may not read members of this server");
			}
			return { discordId, held: 0, outcome: absent ? "absent" : "failed" };
		}
		const member = (await res.json()) as {
			roles?: unknown;
			user?: { username?: unknown };
		};
		const username = member.user?.username;
		const has = new Set(idsOf(member.roles).filter((id) => managed.has(id)));
		const want = new Set(roles.filter((id) => managed.has(id)));
		const changes = [
			...[...has]
				.filter((id) => !want.has(id))
				.map((id) => ["DELETE", id] as const),
			...[...want]
				.filter((id) => !has.has(id))
				.map((id) => ["PUT", id] as const),
		];
		const refused = await apply(discordId, changes, has);
		if (refused) {
			say(
				"Discord refused a change: the bot needs Manage Roles and a role above the ones it gives"
			);
		}
		return {
			discordId,
			held: has.size,
			outcome: refused ? "failed" : "ok",
			...(typeof username === "string" && username ? { username } : {}),
		};
	}

	async function pass(): Promise<void> {
		let failures = 0;
		names = null;
		try {
			const due = (await deps.backend("/roles/due", {})) as {
				enabled?: unknown;
				managed?: unknown;
				maniac?: unknown;
				members?: unknown;
			} | null;
			if (due?.enabled !== true) {
				say("off in the backend (DISCORD_ROLE_RULES)");
				return;
			}
			await makeRoles(due.maniac);
			const managed = new Set(idsOf(due.managed));
			for (const member of membersOf(due.members)) {
				try {
					// biome-ignore lint/performance/noAwaitInLoops: one member at a time
					await deps.backend("/roles/report", await settle(member, managed));
					failures = 0;
				} catch (err) {
					// Not reported, so the member stays due.
					failures += 1;
					if (err instanceof RateLimited || failures >= MAX_FAILURES) {
						throw err;
					}
				}
			}
		} catch (err) {
			// The message only: an error object can hold the token.
			say(`waiting: ${err instanceof Error ? err.message : "error"}`);
		}
	}

	return { pass };
}
