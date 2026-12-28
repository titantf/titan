// What the account export reads and what an account deletion does, per collection,
// worked out from the registered Mongoose schemas so a new model needs no change.
// CEO decisions, 7 Dec 2026 (titan-tf placeholder note, line 29): payment records and
// the deletion record are kept 5 years; workshop items the player made stay, without
// name or SteamID; a store item removed from sale keeps the copies of others.
//
// Modes:
// - keep: rows stay as they are (payments, bans, append-only histories, staff
//   logs, support tickets under their own retention rules). Exported.
// - anonymise: rows stay; the player's SteamID and name fields are cleared,
//   the user id is left pointing at no account ("Unknown player").
// - delete: every row the player owns is deleted.
// - core: the account itself (user, sessions, Steam link, profile), which
//   ./delete.ts removes last.
// In every mode but keep, fields naming the player as the other party (a
// seller's SteamID on a sale they made, say) are cleared too.
import { mongoose } from "@hype/db";
import type { Model, Schema, SchemaType, Types } from "mongoose";

export type PlanMode = "anonymise" | "core" | "delete" | "keep";

export interface CollectionPlan {
	collection: string;
	hidden: string[];
	mode: PlanMode;
	model: Model<unknown>;
	/** Top-level name fields blanked when the rows are anonymised. */
	nameFields: string[];
	/** Paths inside arrays of subdocuments, as "array.field". */
	nestedIds: string[];
	nestedSteam: string[];
	/** Paths whose value is the player's own user id (their rows). */
	ownerIds: string[];
	/** Paths whose value is the player's own SteamID64 (their rows). */
	ownerSteam: string[];
	/** Paths naming the player as the other party; indexed ones only. */
	partyIds: string[];
	partySteam: string[];
	/** Required String paths are cleared to "", optional ones to null. */
	requiredPaths: Set<string>;
	/** Every path holding some player's user id, for the export redaction. */
	userRefs: string[];
}

/** Payment records, kept 5 years (CEO decision). */
export const PAYMENT_COLLECTIONS = [
	"checkout_intents",
	"coupon_claims",
	"creator_code_sales",
	"donations",
	"exchange_orders",
	"key_payment_orders",
	"key_payments",
	"key_trade_offers",
	"payment_orders",
	"plus_subscriptions",
	"promotion_claims",
	"renewal_stops",
	"shop_purchases",
	"sponsorship_requests",
	"startup_invoices",
	"startup_orders",
	"supply_orders",
	"tradebot_donations",
	"voucher_uses",
] as const;

/** Never changed by a deletion. */
export const KEEP_COLLECTIONS = new Set<string>([
	...PAYMENT_COLLECTIONS,
	"account_deletions",
	// Which account a player was moved to (#246): what keeps the old one locked.
	"account_moves",
	// Charges Polar took from a banned account, for staff to refund.
	"banned_charges",
	// The append-only currency ledger: other players' balances and the
	// payment records add up against it (retention keeps it protected too).
	"ledger_entries",
	// Ban history, so a deleted account cannot wash a ban.
	"bans",
	"sourcebans_comms",
	"ban_appeals",
	"ban_appeal_messages",
	"secret_santa_bans",
	"gallery_submit_bans",
	"trade_bans",
	"shadow_bans",
	// What the anti-cheat saw; goes by itself after a year.
	"anticheat_detections",
	// Append-only item histories; their hooks refuse deletes.
	"item_changes",
	"item_history",
	// Staff logs.
	"rcon_commands",
	"server_logs",
	"server_messages",
	// Kept under the support retention rules (services/retention).
	"application_messages",
	"application_threads",
	"bug_report_messages",
	"bug_reports",
	"map_request_messages",
	"map_request_threads",
	"player_report_messages",
	"player_reports",
	"sponsor_order_messages",
	"sponsor_order_threads",
	"sponsorship_messages",
	"sponsorship_threads",
	"staff_application_votes",
	"staff_applications",
	"support_replies",
	"support_reports",
	"support_tickets",
	"titanium_request_messages",
	"titanium_requests",
]);

/** Kept without the player's name or SteamID: things others use or own. */
export const ANONYMISE_COLLECTIONS = new Set<string>([
	// Entries and votes of art contests others took part in (#404).
	"art_contest_entries",
	"art_contest_votes",
	// Weapon changes others voted on; an accepted one is in the game (#1706).
	"balance_suggestions",
	"blog_posts",
	"calendar_posts",
	// Stakes and tickets in finished or running rounds other players were in.
	"casino_giveaway_entries",
	"casino_giveaway_items",
	"casino_lottery_items",
	"casino_lottery_tickets",
	// Others play and rate a card its maker left (#111).
	"challenge_cards",
	"challenge_sets",
	"challenges",
	"coinflip_items",
	// An award stays on the post or thread it was given to (#172).
	"content_awards",
	"emotes",
	// A numbered name tag is given out once, also after its player left (#384).
	"event_agent_tags",
	"forum_threads",
	"game_alerts",
	"help_articles",
	// Both sides of a paid job keep their record of it (#1758).
	"hire_jobs",
	"jackpot_items",
	// The whole server fought a Legend: its health bar, top 10 and final blow stay
	// when the player it was made after leaves.
	"legends_bosses",
	// The other player keeps the table they traded at (90 days, #535).
	"live_trades",
	// The other side of a sale keeps who bid what, without the name.
	"market_auction_bids",
	"market_auctions",
	// Pictures may be in posts that stay; the file stays with its row.
	"media_uploads",
	"mvm_pool",
	"mysterybox_items",
	"patches",
	// The family of pets that others own now is read from these (#3228).
	"pet_breedings",
	"pet_stadium_battles",
	"pet_stadium_reigns",
	"pet_stadiums",
	// The Petdex shows where each species was seen as a stray (#3610).
	"pet_strays",
	"player_contract_payouts",
	"player_contracts",
	// The places of the other players in a tournament count from these (#108).
	"tournament_players",
	// What a sponsor paid in, and who was paid from it (#174).
	"sponsored_quest_payouts",
	"sponsored_quests",
	// The score of the players they traded with is made of these (#1695).
	"trade_ratings",
	"votes",
	"workshop_changelogs",
	"workshop_submissions",
	"workshop_uploads",
]);

/** The account itself; ./delete.ts handles these by hand. */
export const CORE_COLLECTIONS = new Set<string>([
	"account",
	"profiles",
	"session",
	"user",
	"verification",
]);

/** Never in an export: internal bookkeeping with nothing of the player's. */
export const EXPORT_SKIP = new Set<string>([
	"account_deletions",
	"account_exports",
	// Names the staff member and a second Steam account.
	"account_moves",
	// Staff only (#261): it stops working when the player reads it.
	"shadow_bans",
	// Staff only (#2911): it tells a cheater what gave them away.
	"anticheat_detections",
	// Live updates of chats, gone after a minute (#1964).
	"group_chat_signals",
	"idempotency_records",
	"launcher_presence",
	// Short-lived sign-in tokens of other sites, by hash (#539).
	"oauthAccessToken",
	"rate_limits",
	// Sign-in secrets of staff accounts (#484).
	"two_step",
	"two_step_challenges",
	"two_step_proofs",
	"verification",
	// The address and keys that let a server notify a browser (#1532).
	"web_push_subscriptions",
]);

/** Owner paths besides `userId` / `authorId` / `steamId`. */
export const EXTRA_OWNER: Record<string, string[]> = {
	farm_friend_waters: ["giverId", "targetId"],
	group_chat_messages: ["senderId"],
	helper_thanks: ["helperId", "newcomerId"],
	notifications: ["recipientId"],
	profile_comments: ["targetId"],
	referrals: ["referredId", "referrerId"],
	social_blocks: ["blockerId", "blockedId"],
	// Both sides of a conversation, and what was sent and received (#249).
	social_conversations: ["partnerId"],
	social_follows: ["followerId", "followeeId"],
	social_messages: ["senderId", "recipientId"],
	// What others wrote on the player's guestbook goes with the profile (#1552).
	social_posts: ["guestbookOfId"],
	tf2_trade_posts: ["ownerId"],
	workshop_uploads: ["ownerId"],
};

/**
 * Collections where an export reads only the rows found by these user ids. In
 * a private conversation the other player's side says when they read it, and a
 * message between two others may mention the player (#249).
 */
export const EXPORT_OWN_ROWS: Record<string, string[]> = {
	group_chat_invites: ["userId"],
	group_chat_members: ["userId"],
	group_chat_messages: ["senderId"],
	group_chat_reads: ["userId"],
	group_chats: ["ownerId"],
	social_conversations: ["userId"],
	social_messages: ["senderId", "recipientId"],
};

/**
 * Lists of players' user ids (not of subdocuments), which the walk over the
 * schemas does not see: whoever is on one is another party of that row. Each
 * needs an index. ./delete.ts takes the player off them.
 */
export const USER_ID_LISTS: Record<string, string[]> = {
	events: ["coHostIds"],
	hire_jobs: ["busyIds"],
};

/**
 * The same kind of list where other fields of the row name the same players:
 * nothing is looked up by it, an export only hides the other ids on it.
 */
const REPEATED_ID_LISTS: Record<string, string[]> = {
	live_trades: ["seatedIds"],
};

const OWNER_ID_PATHS = new Set(["authorId", "userId"]);
const USER_ID_NAME =
	/^(author|blocked|blocker|buyer|challenger|claimedBy|completer|creator|followee|follower|giver|host|issuer|killer|looter|member|opponent|owner|participant|partner|placer|player|recipient|referred|referrer|reporter|santa|seller|sender|source|target|user|victim|voter|winner)Id$/;
const NAME_FIELD = /^(author|creator|host|owner|seller|user)Name$/;
const NESTED_STEAM = /^steamId$|SteamId$/;

const isObjectId = (type: SchemaType) => type.instance === "ObjectId";
const isString = (type: SchemaType) => type.instance === "String";
const refOf = (type: SchemaType) =>
	(type.options as { ref?: unknown } | undefined)?.ref;

/** True when `path` holds a user id: a User ref, or a user-id name without a ref. */
export function isUserIdPath(path: string, type: SchemaType): boolean {
	if (!isObjectId(type)) {
		return false;
	}
	const ref = refOf(type);
	const leaf = path.split(".").at(-1) ?? path;
	return ref === "User" || (ref === undefined && USER_ID_NAME.test(leaf));
}

/** Leading index keys, so party lookups stay on indexes. */
function indexedPaths(schema: Schema): Set<string> {
	const out = new Set<string>();
	for (const [keys] of schema.indexes()) {
		const [first] = Object.keys(keys);
		if (first) {
			out.add(first);
		}
	}
	return out;
}

function modeOf(collection: string): PlanMode {
	if (CORE_COLLECTIONS.has(collection)) {
		return "core";
	}
	if (KEEP_COLLECTIONS.has(collection)) {
		return "keep";
	}
	return ANONYMISE_COLLECTIONS.has(collection) ? "anonymise" : "delete";
}

const add = (list: string[], path: string) => {
	if (!list.includes(path)) {
		list.push(path);
	}
};

function emptyPlan(collection: string, model: Model<unknown>): CollectionPlan {
	const lists = USER_ID_LISTS[collection] ?? [];
	return {
		collection,
		hidden: [],
		mode: modeOf(collection),
		model,
		nameFields: [],
		nestedIds: [],
		nestedSteam: [],
		ownerIds: [],
		ownerSteam: [],
		partyIds: [...lists],
		partySteam: [],
		requiredPaths: new Set(),
		userRefs: [...lists, ...(REPEATED_ID_LISTS[collection] ?? [])],
	};
}

/** Paths inside an array of subdocuments. */
function addNested(plan: CollectionPlan, path: string, sub: Schema): void {
	sub.eachPath((inner, innerType) => {
		const full = `${path}.${inner}`;
		if (isUserIdPath(inner, innerType)) {
			add(plan.nestedIds, full);
			add(plan.userRefs, full);
		} else if (isString(innerType) && NESTED_STEAM.test(inner)) {
			add(plan.nestedSteam, full);
		}
	});
}

/** A top-level path: owner, other party, or a name field. */
function addTopLevel(
	plan: CollectionPlan,
	path: string,
	type: SchemaType,
	indexed: Set<string>
): void {
	const extra = EXTRA_OWNER[plan.collection] ?? [];
	if (NAME_FIELD.test(path) && isString(type)) {
		add(plan.nameFields, path);
	}
	if (isObjectId(type) && (OWNER_ID_PATHS.has(path) || extra.includes(path))) {
		add(plan.ownerIds, path);
		add(plan.userRefs, path);
	} else if (isUserIdPath(path, type)) {
		add(plan.userRefs, path);
		if (indexed.has(path)) {
			add(plan.partyIds, path);
		}
	} else if (isString(type) && path === "steamId") {
		add(plan.ownerSteam, path);
	} else if (isString(type) && path.endsWith("SteamId")) {
		add(plan.partySteam, path);
	}
}

/** Fold one schema's paths into the plan of its collection. */
export function addSchema(plan: CollectionPlan, schema: Schema): void {
	const indexed = indexedPaths(schema);
	schema.eachPath((path, type) => {
		if ((type.options as { select?: unknown }).select === false) {
			add(plan.hidden, path);
		}
		if (type.isRequired) {
			plan.requiredPaths.add(path);
		}
		const sub = (type as SchemaType & { schema?: Schema }).schema;
		if (type.instance === "Array" && sub) {
			addNested(plan, path, sub);
		} else if (path.includes(".")) {
			if (isUserIdPath(path, type)) {
				add(plan.userRefs, path);
			}
		} else {
			addTopLevel(plan, path, type, indexed);
		}
	});
}

/** One plan per collection that holds anything of a player's. */
export function buildPlans(): CollectionPlan[] {
	const byCollection = new Map<string, CollectionPlan>();
	for (const name of mongoose.modelNames()) {
		const model = mongoose.model(name) as Model<unknown>;
		const collection = model.collection.collectionName;
		let plan = byCollection.get(collection);
		if (!plan) {
			plan = emptyPlan(collection, model);
			byCollection.set(collection, plan);
		}
		addSchema(plan, model.schema);
	}
	return [...byCollection.values()]
		.filter(
			(plan) =>
				plan.collection === "user" ||
				plan.ownerIds.length + plan.ownerSteam.length > 0 ||
				plan.partyIds.length + plan.partySteam.length > 0 ||
				plan.nestedIds.length + plan.nestedSteam.length > 0
		)
		.sort((a, b) => a.collection.localeCompare(b.collection));
}

let cached: CollectionPlan[] | null = null;

/** The plans, built once (the model registry is fixed after boot). */
export function accountPlans(): CollectionPlan[] {
	cached ??= buildPlans();
	return cached;
}

export interface Subject {
	steamId: string | null;
	userId: Types.ObjectId;
}

/** Match an id stored either as an ObjectId or as its string. */
const idValues = (subject: Subject) => ({
	$in: [subject.userId, String(subject.userId)],
});

/** Filter for the rows the player owns. */
export function ownerFilter(
	plan: CollectionPlan,
	subject: Subject
): Record<string, unknown> | null {
	if (plan.collection === "user") {
		return { _id: subject.userId };
	}
	const or: Record<string, unknown>[] = plan.ownerIds.map((path) => ({
		[path]: idValues(subject),
	}));
	if (subject.steamId) {
		for (const path of plan.ownerSteam) {
			or.push({ [path]: subject.steamId });
		}
	}
	return or.length > 0 ? { $or: or } : null;
}

/** Filter for rows that only name the player as the other party. */
export function partyFilter(
	plan: CollectionPlan,
	subject: Subject
): Record<string, unknown> | null {
	const or: Record<string, unknown>[] = [
		...plan.partyIds,
		...plan.nestedIds,
	].map((path) => ({ [path]: idValues(subject) }));
	if (subject.steamId) {
		for (const path of [...plan.partySteam, ...plan.nestedSteam]) {
			or.push({ [path]: subject.steamId });
		}
	}
	return or.length > 0 ? { $or: or } : null;
}

/** Everything of the player's the export reads in one collection. */
export function exportFilter(
	plan: CollectionPlan,
	subject: Subject
): Record<string, unknown> | null {
	if (plan.collection === "user") {
		return { _id: subject.userId };
	}
	const own = EXPORT_OWN_ROWS[plan.collection];
	if (own) {
		return { $or: own.map((path) => ({ [path]: idValues(subject) })) };
	}
	const or = [ownerFilter(plan, subject), partyFilter(plan, subject)].flatMap(
		(filter) => (filter?.$or as Record<string, unknown>[] | undefined) ?? []
	);
	return or.length > 0 ? { $or: or } : null;
}

/** The value a cleared SteamID or name field gets. */
export const clearedValue = (plan: CollectionPlan, path: string) =>
	plan.requiredPaths.has(path) ? "" : null;
