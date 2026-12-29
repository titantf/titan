// The presence service's two parts for the community server: roles for linked
// players (role-sync.ts) and counting who is active, for credits
// (activity.ts). Both are off unless switched on here, and both also need
// their setting in the API (DISCORD_ROLE_RULES, DISCORD_ACTIVITY_CREDITS).
//
//   DISCORD_COMMUNITY_GUILD_ID
//                       the community server's id
//   DISCORD_ROLE_SYNC   on: keep the roles. Needs the Manage Roles permission
//                       and a bot role above the ones it gives
//   DISCORD_ACTIVITY    on: count activity. Asks for the GUILD_MESSAGES
//                       intent, which carries no message text
//
// Who joins the server gets their roles within a minute or two, as long as
// Discord tells the bot about joins (GUILD_MEMBERS, a privileged intent that
// the member log asks for, guild-features.ts). Without it the API's check
// every 6 hours finds them.
//
// They also need BACKEND_URL and BOT_API_TOKEN_FILE, like the staff answers
// (dm-relay.ts). A wrong setting turns only these parts off.
import { type ActivityCounter, createActivityCounter } from "./activity";
import { backendPost } from "./backend-post";
import type { RelayConfig } from "./dm-relay";
import { field, snowflake } from "./dm-reply";
import { createRoleSync } from "./role-sync";

const SNOWFLAKE = /^\d{15,22}$/;
/** How often roles are asked for and finished slots are sent. */
export const COMMUNITY_POLL_MS = 60_000;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface CommunityConfig {
	activity: boolean;
	guildId: string;
	roles: boolean;
}

const switchOf = (value: string | undefined): boolean | null => {
	const text = value?.trim().toLowerCase() || "off";
	return text === "on" || text === "off" ? text === "on" : null;
};

/** The settings, null when both parts are off, or why they cannot run. */
export function communityConfig(
	env: Record<string, string | undefined>
): { config: CommunityConfig | null } | { problem: string } {
	const roles = switchOf(env.DISCORD_ROLE_SYNC);
	const activity = switchOf(env.DISCORD_ACTIVITY);
	if (roles === null || activity === null) {
		return { problem: "DISCORD_ROLE_SYNC and DISCORD_ACTIVITY are on or off." };
	}
	if (!(roles || activity)) {
		return { config: null };
	}
	const guildId = env.DISCORD_COMMUNITY_GUILD_ID?.trim() ?? "";
	return SNOWFLAKE.test(guildId)
		? { config: { activity, guildId, roles } }
		: { problem: "DISCORD_COMMUNITY_GUILD_ID must be the server's id." };
}

export interface Community {
	/** The end of both parts: hands in what is counted so far. Never throws. */
	drain: () => Promise<void>;
	/** Gateway events for the activity count, null when that is off. */
	onEvent: ActivityCounter["onEvent"] | null;
	/** Gateway events for the roles: someone who joins is looked at soon. */
	onJoin: (type: string, data: unknown) => void;
	/** Runs both parts every COMMUNITY_POLL_MS from now on. */
	start: () => void;
}

export function createCommunity(
	config: CommunityConfig,
	deps: {
		backend: RelayConfig;
		botToken: string;
		fetch?: FetchLike;
		log: (line: string) => void;
	}
): Community {
	const shared = {
		backend: backendPost(deps.backend, deps.fetch),
		guildId: config.guildId,
		log: deps.log,
	};
	const counter = config.activity ? createActivityCounter(shared) : null;
	const roles = config.roles
		? createRoleSync({ ...shared, botToken: deps.botToken, fetch: deps.fetch })
		: null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let stopped = false;

	async function tick(): Promise<void> {
		await Promise.all([counter?.flush(), roles?.pass()]);
		if (!stopped) {
			timer = setTimeout(tick, COMMUNITY_POLL_MS);
		}
	}

	function onJoin(type: string, data: unknown): void {
		const user = field(data, "user");
		const discordId = snowflake(field(user, "id"));
		if (
			!(roles && discordId) ||
			type !== "GUILD_MEMBER_ADD" ||
			field(data, "guild_id") !== config.guildId ||
			field(user, "bot") === true
		) {
			return;
		}
		shared.backend("/roles/joined", { discordId }).catch((error: unknown) => {
			// The 6-hourly check finds them. Never the id in the log.
			const why = error instanceof Error ? error.message : "failed";
			deps.log(`presence: roles: a join was not passed on: ${why}`);
		});
	}

	return {
		async drain() {
			stopped = true;
			if (timer) {
				clearTimeout(timer);
			}
			await counter?.flush(true);
		},
		onEvent: counter?.onEvent ?? null,
		onJoin,
		start() {
			timer = setTimeout(tick, COMMUNITY_POLL_MS);
		},
	};
}
