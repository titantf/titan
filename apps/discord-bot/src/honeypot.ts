// The honeypot channel: a channel that tells people not to write in it. Spam
// bots write everywhere, so a message there from anyone who is not staff is
// deleted and its author banned, with their last day of messages removed, and
// the ban is posted to the moderation log. It needs only GUILD_MESSAGES (who
// wrote where, not what) and the Ban Members and Manage Messages permissions.
//
// Staff are the server's owner and members with a role that may ban, kick,
// time out, manage messages, manage the server or is an administrator, read
// from the server's roles (kept 10 minutes). When the roles cannot be read,
// nothing is done. A ban that fails is tried again at their next message there.
// Discord's own notices (a join, a boost) carry the member as their author and
// are left alone.
// Log lines never hold a user id or the message.
import type { DiscordSend } from "./discord-queue";
import { field, snowflake } from "./dm-reply";
import { Color, type Post, userName } from "./guild-logs";

export const HONEYPOT_REASON = "Honeypot: wrote in the honeypot channel";
/** One day of their messages is removed with the ban. */
export const DELETE_SECONDS = 86_400;
const ROLES_MS = 10 * 60_000;
/** Message types somebody wrote: a message, and a reply. */
const WRITTEN: ReadonlySet<unknown> = new Set([undefined, 0, 19]);
/** Members banned lately: their next messages are only deleted. */
const MAX_HANDLED = 1000;
/** After this a member who wrote again was unbanned, and is banned again. */
const HANDLED_MS = 10 * 60_000;

/** Permission bits that make a role staff (administrator to moderate members). */
export const STAFF_PERMISSIONS: readonly bigint[] = [
	2n, // KICK_MEMBERS
	4n, // BAN_MEMBERS
	8n, // ADMINISTRATOR
	32n, // MANAGE_GUILD
	8192n, // MANAGE_MESSAGES
	1_099_511_627_776n, // MODERATE_MEMBERS (1 << 40)
];

export const hasPermission = (permissions: bigint, bit: bigint) =>
	(permissions / bit) % 2n === 1n;

const toBigInt = (value: unknown): bigint => {
	try {
		return typeof value === "string" ? BigInt(value) : 0n;
	} catch {
		return 0n;
	}
};

export interface HoneypotDeps {
	channelId: string;
	guildId: string;
	log: (line: string) => void;
	/** The moderation log's channel, or null to post nothing. */
	logChannelId: string | null;
	now?: () => number;
	post: Post;
	send: DiscordSend;
}

interface GuildInfo {
	at: number;
	owner: string | null;
	staffRoles: Set<string>;
}

export function createHoneypot(deps: HoneypotDeps) {
	const now = deps.now ?? Date.now;
	/** When each member was banned (or their ban was asked for). */
	const handled = new Map<string, number>();
	/** Members whose ban failed: told once, tried at each message. */
	const failed = new Set<string>();
	let guild: GuildInfo | null = null;
	const pending = new Set<Promise<void>>();

	async function guildInfo(): Promise<GuildInfo | null> {
		if (guild && now() - guild.at < ROLES_MS) {
			return guild;
		}
		const answer = await deps.send({
			method: "GET",
			path: `/guilds/${deps.guildId}`,
		});
		const roles = field(answer.json, "roles");
		if (answer.status !== 200 || !Array.isArray(roles)) {
			deps.log(
				`presence: warning: honeypot: Discord answered ${answer.status || "nothing"} on the server's roles; nothing done`
			);
			return null;
		}
		const staffRoles = new Set<string>();
		for (const role of roles) {
			const id = snowflake(field(role, "id"));
			const permissions = toBigInt(field(role, "permissions"));
			if (
				id &&
				STAFF_PERMISSIONS.some((bit) => hasPermission(permissions, bit))
			) {
				staffRoles.add(id);
			}
		}
		guild = {
			at: now(),
			owner: snowflake(field(answer.json, "owner_id")),
			staffRoles,
		};
		return guild;
	}

	async function isStaff(
		userId: string,
		data: unknown
	): Promise<boolean | null> {
		const info = await guildInfo();
		if (!info) {
			return null;
		}
		const roles = field(field(data, "member"), "roles");
		const mine = [deps.guildId, ...(Array.isArray(roles) ? roles : [])];
		return (
			info.owner === userId ||
			mine.some((role) => typeof role === "string" && info.staffRoles.has(role))
		);
	}

	const isHandled = (userId: string) =>
		now() - (handled.get(userId) ?? Number.NEGATIVE_INFINITY) < HANDLED_MS;

	/** Lets the oldest go once there are too many. */
	function trim(members: Set<string> | Map<string, number>) {
		if (members.size > MAX_HANDLED) {
			const oldest = members.keys().next().value;
			if (oldest !== undefined) {
				members.delete(oldest);
			}
		}
	}

	async function handle(data: unknown, userId: string, messageId: string) {
		const remove = () =>
			deps.send({
				method: "DELETE",
				path: `/channels/${deps.channelId}/messages/${messageId}`,
				reason: HONEYPOT_REASON,
			});
		if (isHandled(userId)) {
			await remove();
			return;
		}
		const staff = await isStaff(userId, data);
		if (staff !== false) {
			return;
		}
		// Another message of a burst came first while the roles were read.
		if (isHandled(userId)) {
			await remove();
			return;
		}
		// Before the ban, so that a burst of messages asks for it once.
		handled.delete(userId);
		handled.set(userId, now());
		trim(handled);
		await remove();
		const ban = await deps.send({
			body: { delete_message_seconds: DELETE_SECONDS },
			method: "PUT",
			path: `/guilds/${deps.guildId}/bans/${userId}`,
			reason: HONEYPOT_REASON,
		});
		const banned = ban.status >= 200 && ban.status < 300;
		deps.log(
			banned
				? "presence: honeypot: banned a member"
				: `presence: warning: honeypot: Discord answered ${ban.status || "nothing"} on the ban (the bot needs Ban Members and a role above theirs)`
		);
		const told = failed.has(userId);
		if (banned) {
			failed.delete(userId);
		} else {
			handled.delete(userId);
			failed.add(userId);
			trim(failed);
		}
		if (!deps.logChannelId || (told && !banned)) {
			return;
		}
		await deps.post("honeypot", deps.logChannelId, {
			embeds: [
				{
					color: Color.ban,
					fields: [
						{
							inline: true,
							name: "Member",
							value: `<@${userId}> ${userName(field(data, "author"))}`,
						},
						{ inline: true, name: "Channel", value: `<#${deps.channelId}>` },
						{
							name: "Result",
							value: banned
								? "Banned; their messages from the last day were removed"
								: `The ban failed: Discord answered ${ban.status || "nothing"}. The bot needs Ban Members and a role above theirs.`,
						},
					],
					footer: { text: `User ${userId}` },
					timestamp: new Date(now()).toISOString(),
					title: banned ? "Honeypot ban" : "Honeypot ban failed",
				},
			],
		});
	}

	return {
		onEvent(type: string, data: unknown): void {
			const author = field(data, "author");
			const userId = snowflake(field(author, "id"));
			const messageId = snowflake(field(data, "id"));
			if (
				type !== "MESSAGE_CREATE" ||
				field(data, "guild_id") !== deps.guildId ||
				field(data, "channel_id") !== deps.channelId ||
				!(userId && messageId && WRITTEN.has(field(data, "type"))) ||
				field(author, "bot") === true ||
				field(data, "webhook_id")
			) {
				return;
			}
			const job = handle(data, userId, messageId).catch(() => {
				deps.log("presence: warning: honeypot: handling a message failed");
			});
			pending.add(job);
			job.finally(() => pending.delete(job));
		},
		/** Waits for the messages being handled (for tests and shutdown). */
		async settled(): Promise<void> {
			await Promise.all([...pending]);
		},
	};
}

export type Honeypot = ReturnType<typeof createHoneypot>;
