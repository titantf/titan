// User lookup for the admin console (legacy list_users.php search + the
// player pickers of edit.php / manage.php).

import { hasRole, highestRole, type Role } from "@hype/auth/lib/roles";
import { WALLET_CURRENCIES } from "@hype/contracts/ledger";
import { LINKED_ACCOUNT_PROVIDERS } from "@hype/contracts/linked-accounts";
import type { AdminUserSort } from "@hype/contracts/staff-people";
import {
	AccountModel,
	LedgerEntryModel,
	type mongoose,
	ProfileModel,
	RoleGrantModel,
	ServerLogModel,
	UserModel,
} from "@hype/db";
import { isAllServers, normalizeServers } from "@hype/db/lib/server-scope";

import { isLifetime } from "../commerce/plus";
import { staffPerkUserIds } from "../commerce/staff-perk";
import { isPlusActive } from "../core/badges";
import { joinDateOrNull } from "../core/join-date";
import { latestMoveOf } from "./account-moves/record";
import { banHistory } from "./bans";
import { toServerLogDto } from "./logs";
import { formatFlags } from "./staff";
import {
	NAME_SORT_COLLATION,
	type UserFilters,
	userFilter,
	userSort,
} from "./user-filters";
import { loadSessions, profileQuery, resolveProfileLink } from "./user-query";

export const USER_SEARCH_LIMIT = 50;

export interface UserRow {
	avatar: string;
	banExpires: Date | null;
	banned: boolean;
	createdAt: Date | null;
	id: string;
	joinedAt: Date | null;
	lastSeenWebAt: Date | null;
	name: string;
	plusLifetime: boolean;
	plusStaffPerk: boolean;
	plusUntil: Date | null;
	role: string;
	steamId: string;
	username: string | null;
}

const PROFILE_FIELDS = {
	avatar: 1,
	joinedAt: 1,
	lastSeenWebAt: 1,
	name: 1,
	plusUntil: 1,
	steamId: 1,
	userId: 1,
	username: 1,
} as const;

const USER_FIELDS = {
	banExpires: 1,
	banned: 1,
	createdAt: 1,
	image: 1,
	name: 1,
	role: 1,
} as const;

interface ProfileLite {
	_id?: mongoose.Types.ObjectId;
	avatar?: string;
	joinedAt?: Date;
	lastSeenWebAt?: Date;
	name?: string;
	plusUntil?: Date | null;
	steamId: string;
	userId: mongoose.Types.ObjectId;
	username?: string;
}

interface UserLite {
	_id: mongoose.Types.ObjectId;
	banExpires?: Date | null;
	banned?: boolean;
	createdAt?: Date;
	image?: string;
	name: string;
	role?: string;
	steamId?: string;
}

function toRow(
	p: ProfileLite,
	u: UserLite | undefined,
	perk: Set<string>
): UserRow {
	return {
		avatar: p.avatar || u?.image || "",
		banExpires: u?.banExpires ?? null,
		banned: Boolean(u?.banned),
		createdAt: joinDateOrNull(u?.createdAt),
		id: String(p.userId),
		joinedAt: joinDateOrNull(p.joinedAt) ?? joinDateOrNull(u?.createdAt),
		lastSeenWebAt: p.lastSeenWebAt ?? null,
		name: p.name || u?.name || "",
		plusLifetime: isLifetime(p.plusUntil),
		plusStaffPerk: perk.has(String(p.userId)),
		plusUntil: p.plusUntil ?? null,
		role: u?.role ?? "user",
		steamId: p.steamId,
		username: p.username ?? null,
	};
}

export interface UserSearch extends UserFilters {
	limit: number;
	page: number;
	q?: string;
	sort?: AdminUserSort;
}

/** Most matches counted for a free-text search (bounded count). */
export const USER_SEARCH_COUNT_CAP = 1000;

/**
 * Staff on this page whose Titan Plus is only the staff perk. Asked only for
 * staff rows with Titan Plus, so a page of players costs no extra query.
 */
function perkOnPage(
	profiles: ProfileLite[],
	users: Map<string, UserLite>,
	now: Date
): Promise<Set<string>> {
	const staff = profiles.filter(
		(p) =>
			isPlusActive(p.plusUntil, now) &&
			hasRole(users.get(String(p.userId))?.role, "mod")
	);
	return staffPerkUserIds(
		now,
		staff.map((p) => p.userId)
	);
}

/**
 * Players that match the filter. Without a filter the exact count read all
 * 473,000 profiles, half a second each time staff opened the list (#3042).
 * Free-text totals are capped (the pager shows "1000+" pages worth).
 */
async function countProfiles(
	filter: Record<string, unknown>,
	freeText: boolean
): Promise<number> {
	if (Object.keys(filter).length === 0) {
		return await ProfileModel.estimatedDocumentCount();
	}
	return await ProfileModel.countDocuments(
		filter,
		freeText ? { limit: USER_SEARCH_COUNT_CAP } : {}
	);
}

/**
 * Search players by name / username (case-insensitive prefix) or any SteamID
 * format (exact), optionally filtered by role, staff, ban state or Titan
 * Plus, sorted by last seen (default), join date or name. Pages and totals
 * are exact for the filters; free-text totals are capped, and the total of
 * everybody comes from the collection's own count, like the "All" chip.
 */
export async function searchUsers(
	input: UserSearch,
	now = new Date()
): Promise<{ items: UserRow[]; total: number }> {
	const skip = (input.page - 1) * input.limit;
	const profileFilter = {
		...profileQuery(await resolveProfileLink(input.q)),
		...(await userFilter(input, now)),
	};
	const page = ProfileModel.find(profileFilter, PROFILE_FIELDS)
		.sort(userSort(input.sort))
		.skip(skip)
		.limit(input.limit);
	// A to Z without regard to case, on the collated name index. Not with a
	// free-text query: its prefix ranges are binary (text-search.ts).
	if (input.sort === "name" && !input.q) {
		page.collation(NAME_SORT_COLLATION);
	}
	const [profiles, total] = await Promise.all([
		page.lean<ProfileLite[]>(),
		countProfiles(profileFilter, Boolean(input.q)),
	]);
	const users = await UserModel.find(
		{ _id: { $in: profiles.map((p) => p.userId) } },
		USER_FIELDS
	).lean<UserLite[]>();
	const byId = new Map(users.map((u) => [String(u._id), u]));
	const perk = input.plus
		? new Set<string>()
		: await perkOnPage(profiles, byId, now);
	return {
		items: profiles.map((p) => toRow(p, byId.get(String(p.userId)), perk)),
		total,
	};
}

/** Rows for these user ids, in their order (the staff player pickers, #1056). */
export async function userRowsByIds(
	ids: string[],
	now = new Date()
): Promise<UserRow[]> {
	if (ids.length === 0) {
		return [];
	}
	const profiles = await ProfileModel.find(
		{ userId: { $in: ids } },
		PROFILE_FIELDS
	).lean<ProfileLite[]>();
	const users = await UserModel.find(
		{ _id: { $in: profiles.map((p) => p.userId) } },
		USER_FIELDS
	).lean<UserLite[]>();
	const byId = new Map(users.map((u) => [String(u._id), u]));
	const perk = await perkOnPage(profiles, byId, now);
	const rows = new Map(
		profiles.map((p) => [
			String(p.userId),
			toRow(p, byId.get(String(p.userId)), perk),
		])
	);
	return ids.flatMap((id) => rows.get(id) ?? []);
}

/** Who is looking at a user's detail page. */
export interface DetailViewer {
	id: string;
	role?: string | null;
}

/**
 * Session IPs / user agents are shown to admins and above, and only for
 * targets strictly below them (root sees everyone; anyone sees themselves).
 * Mods get a redacted list (date + country).
 */
export function canSeeSessionDetails(
	viewer: DetailViewer,
	target: { id: string; role?: string | null }
): boolean {
	if (viewer.id === target.id) {
		return true;
	}
	const mine: Role = highestRole(viewer.role);
	if (!hasRole(mine, "admin")) {
		return false;
	}
	return mine === "root" || !hasRole(target.role, mine);
}

/** The staff flag that leaves the account out of the seasons (#753). */
const seasonFlag = (user: {
	seasonExcluded?: boolean | null;
	seasonExcludedReason?: string | null;
}) => ({
	seasonExcluded: Boolean(user.seasonExcluded),
	seasonExcludedReason: user.seasonExcludedReason ?? null,
});

/**
 * The Discord and GitHub accounts linked to this one. Who they are is personal
 * like a session's address, so it follows the same rule (`details`).
 */
async function linkedAccounts(
	userId: mongoose.Types.ObjectId,
	details: boolean
) {
	const rows = await AccountModel.find(
		{ providerId: { $in: [...LINKED_ACCOUNT_PROVIDERS] }, userId },
		{ accountId: 1, createdAt: 1, providerId: 1, username: 1 }
	).lean();
	return LINKED_ACCOUNT_PROVIDERS.flatMap((provider) => {
		const row = rows.find((r) => r.providerId === provider);
		return row
			? {
					accountId: details ? row.accountId : null,
					linkedAt: row.createdAt,
					provider,
					username: details ? (row.username ?? null) : null,
				}
			: [];
	});
}

/** Everything the user detail page shows (sessions redacted per viewer). */
export async function getUserDetail(
	userId: string | mongoose.Types.ObjectId,
	viewer: DetailViewer
) {
	const now = new Date();
	const [user, profile] = await Promise.all([
		UserModel.findById(userId).lean<
			UserLite & {
				banReason?: string | null;
				email: string;
				seasonExcluded?: boolean | null;
				seasonExcludedReason?: string | null;
			}
		>(),
		ProfileModel.findOne({ userId }).lean(),
	]);
	if (!user) {
		return null;
	}
	const steamId = user.steamId ?? profile?.steamId ?? null;
	const sessionDetails = canSeeSessionDetails(viewer, {
		id: String(user._id),
		role: user.role,
	});
	const staffWithPlus =
		hasRole(user.role, "mod") && isPlusActive(profile?.plusUntil, now);
	const [grant, accounts, sessions, ledger, logs, bans, perk, accountMove] =
		await Promise.all([
			steamId ? RoleGrantModel.findOne({ steamId }).lean() : null,
			linkedAccounts(user._id, sessionDetails),
			loadSessions(user._id, sessionDetails),
			LedgerEntryModel.find({
				currency: { $in: [...WALLET_CURRENCIES] },
				userId,
			})
				.sort({ createdAt: -1 })
				.limit(25)
				.lean(),
			ServerLogModel.find({ actorId: userId })
				.sort({ createdAt: -1 })
				.limit(10)
				.lean(),
			banHistory(steamId),
			staffWithPlus ? staffPerkUserIds(now, [user._id]) : new Set<string>(),
			latestMoveOf(user._id),
		]);
	// The shown wallets: retired daily tokens (#1000) stay stored, unlisted.
	const balances = Object.fromEntries(
		WALLET_CURRENCIES.map((c) => [c, profile?.[c] ?? 0])
	);
	// An active ban limited to some servers (newest first); site bans are `user.banned`.
	const serverBan = bans.find(
		(b) =>
			!(b.revokedAt || isAllServers(b.servers)) &&
			(b.permanent || (b.expiresAt !== null && b.expiresAt > now))
	);
	return {
		accountMove,
		accounts,
		balances,
		bans,
		ledger: ledger.map((l) => ({
			_id: String(l._id),
			balanceAfter: l.balanceAfter,
			createdAt: l.createdAt,
			currency: l.currency,
			delta: l.delta,
			id: String(l._id),
			meta: l.meta ?? null,
			reason: l.reason,
		})),
		logs: logs.map(toServerLogDto),
		profile: profile
			? {
					avatar: profile.avatar,
					country: profile.country,
					joinedAt: joinDateOrNull(profile.joinedAt),
					lastPlayedAt: profile.lastPlayedAt ?? null,
					lastSeenWebAt: profile.lastSeenWebAt ?? null,
					name: profile.name,
					plusLifetime: isLifetime(profile.plusUntil),
					plusStaffPerk: perk.has(String(user._id)),
					plusUntil: profile.plusUntil ?? null,
					score: profile.score,
					status: profile.status,
					steamId: profile.steamId,
					username: profile.username ?? null,
				}
			: null,
		serverBan: serverBan
			? {
					expiresAt: serverBan.permanent ? null : serverBan.expiresAt,
					reason: serverBan.reason,
					servers: serverBan.servers,
				}
			: null,
		sessionDetails,
		sessions,
		staff: grant
			? {
					expiresAt: grant.expiresAt ?? null,
					flags: formatFlags(grant.flags, grant.immunity),
					nickname: grant.nickname,
					role: user.role ?? "user",
					servers: normalizeServers(grant.servers),
				}
			: null,
		user: {
			banExpires: user.banExpires ?? null,
			banned: Boolean(user.banned),
			banReason: user.banReason ?? null,
			createdAt: joinDateOrNull(user.createdAt),
			id: String(user._id),
			image: user.image ?? null,
			name: user.name,
			role: user.role ?? "user",
			...seasonFlag(user),
			steamId,
		},
	};
}
