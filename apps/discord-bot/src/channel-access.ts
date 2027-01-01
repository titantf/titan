// Whether everybody who can see one channel can also see another, from the
// server's roles and the permission overwrites of both channels, read fresh
// from Discord. The starboard asks it before it copies a message. It is strict:
// any mix of roles that opens the first channel must open the second, also one
// that nobody has now, and an answer Discord does not give is null, never yes.
// An age-restricted channel is open only to one that is age-restricted too.
//
// Administrators see every channel, so their roles are left out. So are the
// bot's own role and overwrite: only the bot has those.
import type { DiscordSend } from "./discord-queue";
import { field, snowflake } from "./dm-reply";
import { hasPermission } from "./honeypot";

const VIEW_CHANNEL = 1024n;
const ADMINISTRATOR = 8n;
const PUBLIC_THREADS: ReadonlySet<unknown> = new Set([10, 11]);
const PRIVATE_THREAD = 12;
const MEMBER_OVERWRITE = 1;
const DIGITS = /^\d+$/;

interface Role {
	id: string;
	/** Has View Channel in the whole server. */
	views: boolean;
}

interface ServerRoles {
	everyoneViews: boolean;
	roles: Role[];
}

/** What a channel's overwrites do to View Channel, by role or member id. */
interface Overwrites {
	members: Map<string, boolean>;
	roles: Map<string, boolean>;
}

const permissionBits = (value: unknown): bigint | null =>
	typeof value === "string" && DIGITS.test(value) ? BigInt(value) : null;

function readRoles(guildId: string, guild: unknown): ServerRoles | null {
	const rows = field(guild, "roles");
	if (!Array.isArray(rows)) {
		return null;
	}
	let everyoneViews: boolean | null = null;
	const roles: Role[] = [];
	for (const row of rows) {
		const id = snowflake(field(row, "id"));
		const bits = permissionBits(field(row, "permissions"));
		if (!id || bits === null) {
			return null;
		}
		const views = hasPermission(bits, VIEW_CHANNEL);
		if (id === guildId) {
			everyoneViews = views;
		} else if (
			!(
				hasPermission(bits, ADMINISTRATOR) ||
				field(field(row, "tags"), "bot_id")
			)
		) {
			roles.push({ id, views });
		}
	}
	return everyoneViews === null ? null : { everyoneViews, roles };
}

function readOverwrites(
	channel: unknown,
	botId: string | null
): Overwrites | null {
	const rows = field(channel, "permission_overwrites");
	if (!Array.isArray(rows)) {
		return null;
	}
	const found: Overwrites = { members: new Map(), roles: new Map() };
	for (const row of rows) {
		const id = snowflake(field(row, "id"));
		const allow = permissionBits(field(row, "allow"));
		const deny = permissionBits(field(row, "deny"));
		if (!id || allow === null || deny === null) {
			return null;
		}
		const allows = hasPermission(allow, VIEW_CHANNEL);
		if (id !== botId && (allows || hasPermission(deny, VIEW_CHANNEL))) {
			const member = field(row, "type") === MEMBER_OVERWRITE;
			(member ? found.members : found.roles).set(id, allows);
		}
	}
	return found;
}

/** Discord's own order: member, then roles (one yes wins), @everyone, server. */
function sees(
	channel: Overwrites,
	guildId: string,
	everyoneViews: boolean,
	held: readonly Role[],
	member: string | null
): boolean {
	const own = member ? channel.members.get(member) : undefined;
	if (own !== undefined) {
		return own;
	}
	const byRole = held.map((role) => channel.roles.get(role.id));
	if (byRole.includes(true)) {
		return true;
	}
	if (byRole.includes(false)) {
		return false;
	}
	return (
		channel.roles.get(guildId) ??
		(everyoneViews || held.some((role) => role.views))
	);
}

/**
 * True when nobody sees `board` without `source`. One role can open the board
 * and another one close the source, and more roles never add a new case, so
 * every pair is all there is to try. Roles that do the same are tried once.
 */
function covers(
	{ everyoneViews, roles }: ServerRoles,
	guildId: string,
	board: Overwrites,
	source: Overwrites
): boolean {
	const kinds = new Map<string, Role>();
	for (const role of roles) {
		const kind = [
			role.views,
			board.roles.get(role.id),
			source.roles.get(role.id),
		];
		kinds.set(kind.join(), role);
	}
	const tried = [...kinds.values()];
	const holdings: Role[][] = [
		[],
		...tried.flatMap((a) => tried.map((b) => [a, b])),
	];
	const members = [null, ...board.members.keys(), ...source.members.keys()];
	return members.every((member) =>
		holdings.every(
			(held) =>
				!sees(board, guildId, everyoneViews, held, member) ||
				sees(source, guildId, everyoneViews, held, member)
		)
	);
}

/**
 * Whether everybody who can see `boardId` can see `channelId` too. A public
 * thread counts as its channel and a private thread is never open to all.
 * Null when Discord does not say.
 */
export async function everybodySees(
	send: DiscordSend,
	ids: {
		boardId: string;
		botId: string | null;
		channelId: string;
		guildId: string;
	}
): Promise<boolean | null> {
	const read = async (path: string): Promise<unknown> => {
		const answer = await send({ method: "GET", path });
		return answer.status === 200 ? answer.json : null;
	};
	const [guild, board, channel] = await Promise.all([
		read(`/guilds/${ids.guildId}`),
		read(`/channels/${ids.boardId}`),
		read(`/channels/${ids.channelId}`),
	]);
	const type = field(channel, "type");
	if (type === PRIVATE_THREAD) {
		return false;
	}
	let source = channel;
	if (PUBLIC_THREADS.has(type)) {
		const parent = snowflake(field(channel, "parent_id"));
		source = parent ? await read(`/channels/${parent}`) : null;
	}
	// Discord asks for the reader's age at the channel, not at a copy elsewhere.
	if (field(source, "nsfw") === true && field(board, "nsfw") !== true) {
		return false;
	}
	const roles = readRoles(ids.guildId, guild);
	const boardRules = readOverwrites(board, ids.botId);
	const sourceRules = readOverwrites(source, ids.botId);
	return roles && boardRules && sourceRules
		? covers(roles, ids.guildId, boardRules, sourceRules)
		: null;
}
