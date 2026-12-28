// The shape of a retention rule, and the guard every rule passes before a run.
import type { mongoose } from "@hype/db";

import type { Holds } from "./holds";

export type Filter = Record<string, unknown>;
export type Row = { _id: mongoose.Types.ObjectId } & Record<string, unknown>;

export interface RuleContext {
	cutoff: Date;
	holds: Holds;
	now: Date;
}

export interface RemoveResult {
	/** Rows deleted (a "close" rule: rows closed). */
	deleted: number;
	/** Dependent rows deleted with them, by collection (ticket replies). */
	dependents?: Record<string, number>;
}

/**
 * What a deleting run does to a rule's rows: "delete" them (the default), or
 * "close" them (support tickets with no reply for 12 months: the rows stay,
 * and a "delete" rule takes them later).
 */
export type RuleAction = "close" | "delete";

export interface RetentionRule {
	/** Default "delete". */
	action?: RuleAction;
	/** Date field the age is measured on; the sweep walks it oldest first. */
	ageField: string;
	/** Count the dependent rows `remove` would delete with `ids`. */
	countDependents?: (
		ids: mongoose.Types.ObjectId[]
	) => Promise<Record<string, number>>;
	/** The period, one of the constants in ./periods. */
	days: number;
	/** Collections `remove` also deletes from (checked by `assertRuleSafe`). */
	dependents?: readonly string[];
	/** Rows past the period, before any hold. */
	expired: (cutoff: Date) => Filter;
	/** Ids of rows in a batch that must stay for a reason no query can express. */
	keep?: (rows: Row[], ctx: RuleContext) => Promise<Set<string>>;
	model: { collection: mongoose.Collection };
	/**
	 * Names the rule in the report and in a run's `cutoffs`. Default: its
	 * collection; required when two rules share one.
	 */
	name?: string;
	/** Excludes every row a hold, a valid session or a payment points at. */
	notHeld: (ctx: RuleContext) => Promise<Filter> | Filter;
	/** Fields `keep` reads. */
	projection?: Record<string, 1>;
	/** Delete (or close) `ids`, re-checking `filter`. Default: one deleteMany. */
	remove?: (
		ids: mongoose.Types.ObjectId[],
		filter: Filter,
		ctx: RuleContext
	) => Promise<RemoveResult>;
	/**
	 * Other collections `remove` inserts into or updates (a closing note and
	 * its notification; checked by `assertRuleSafe` like `dependents`).
	 */
	writes?: readonly string[];
}

/**
 * Collections no retention rule may delete from or write to: accounts and
 * profiles, sign-in sessions, bans, the wallet ledger, every payment record
 * and the awards players paid for.
 */
export const PROTECTED_COLLECTIONS: ReadonlySet<string> = new Set([
	"account",
	"bans",
	"checkout_intents",
	"content_awards",
	"coupon_claims",
	"creator_code_sales",
	"donations",
	"exchange_orders",
	"key_payment_orders",
	"key_payments",
	"ledger_entries",
	"payment_orders",
	"plus_subscriptions",
	"profiles",
	"promotion_claims",
	"session",
	"shadow_bans",
	"shop_purchases",
	"startup_invoices",
	"startup_orders",
	"supply_orders",
	"tradebot_donations",
	"user",
	"verification",
	"voucher_uses",
]);

/**
 * The only collections a retention rule may delete from or write to
 * (allow-list). A rule, a dependent it deletes with its rows, or a collection
 * it writes, on any other collection is refused before the run reads
 * anything. No rule deletes from `ban_reviews` or `role_levels`: a deleted
 * appeal is taken out of its staff vote (./appeal-rule), and a deleted Hero
 * application leaves the player's level behind (./application-rule).
 */
export const SWEPT_COLLECTIONS: ReadonlySet<string> = new Set([
	"application_messages",
	"application_threads",
	"ban_appeal_messages",
	"ban_appeals",
	"ban_reviews",
	"bug_report_messages",
	"bug_reports",
	"chat_messages",
	"device_sessions",
	"map_request_messages",
	"map_request_threads",
	"notifications",
	"player_report_messages",
	"player_reports",
	"role_levels",
	"server_connects",
	"server_disconnects",
	"sponsor_order_messages",
	"sponsor_order_threads",
	"sponsorship_messages",
	"sponsorship_threads",
	"staff_application_votes",
	"staff_applications",
	"support_replies",
	"support_reports",
	"support_tickets",
	"support_topics",
	"titanium_request_messages",
	"titanium_requests",
]);

/** The collection a rule deletes from. */
export const ruleCollection = (rule: RetentionRule): string =>
	rule.model.collection.collectionName;

/** The rule's name in the report and in `cutoffs`. */
export const ruleName = (rule: RetentionRule): string =>
	rule.name ?? ruleCollection(rule);

/**
 * Throws unless every collection a rule deletes from or writes to is on the
 * allow-list (SWEPT_COLLECTIONS). The deny-list (PROTECTED_COLLECTIONS) is a
 * second, independent check: a protected collection stays refused even if it
 * is ever added to the allow-list by mistake.
 */
export function assertRuleSafe(rule: RetentionRule): void {
	const touched = [
		ruleCollection(rule),
		...(rule.dependents ?? []),
		...(rule.writes ?? []),
	];
	for (const name of touched) {
		if (!SWEPT_COLLECTIONS.has(name)) {
			throw new Error(
				`retention: ${name} is not a collection the sweep may delete from or write to`
			);
		}
		if (PROTECTED_COLLECTIONS.has(name)) {
			throw new Error(`retention: ${name} is protected and never swept`);
		}
	}
}
