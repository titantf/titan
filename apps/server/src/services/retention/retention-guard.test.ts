// The guard every rule passes before a run, without a database: an
// allow-list of the collections the sweep may delete from or write to, and
// the deny-list of protected collections as a second check.
import { describe, expect, test } from "bun:test";
import { BanModel, ChatMessageModel, mongoose } from "@hype/db";
import { idleTicketRule } from "./idle-ticket-rule";
import {
	assertRuleSafe,
	PROTECTED_COLLECTIONS,
	type RetentionRule,
	ruleCollection,
	SWEPT_COLLECTIONS,
} from "./rule";
import { chatMessageRule, RETENTION_RULES } from "./rules";
import { runRetention } from "./sweep";

/** A rule like the chat rule, but on (or also deleting from) `name`. */
const fakeModel = (name: string) =>
	({ collection: { collectionName: name } }) as RetentionRule["model"];
const ruleOn = (name: string): RetentionRule => ({
	...chatMessageRule,
	model: fakeModel(name),
});
const ruleDeletingFrom = (name: string): RetentionRule => ({
	...chatMessageRule,
	dependents: [name],
	model: ChatMessageModel,
});
/** Like the idle-ticket rule, but also writing to `name`. */
const ruleWriting = (name: string): RetentionRule => ({
	...idleTicketRule,
	writes: [...(idleTicketRule.writes ?? []), name],
});

/** What the guard says of a collection off the allow-list, deleted from or written. */
const NOT_ALLOWED = "not a collection the sweep may delete from or write to";

/** Every collection a registered model writes to. */
const modelCollections = () =>
	[
		...new Set(
			mongoose
				.modelNames()
				.map((name) => mongoose.model(name).collection.collectionName)
		),
	].sort();

describe("allow-list", () => {
	test("it is the collections the periods cover, plus the two a rule only updates", () => {
		expect([...SWEPT_COLLECTIONS].sort()).toEqual([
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
	});

	test("every rule passes the guard", () => {
		for (const rule of RETENTION_RULES) {
			expect(() => assertRuleSafe(rule)).not.toThrow();
			expect(SWEPT_COLLECTIONS.has(ruleCollection(rule))).toBe(true);
		}
	});

	test("the idle-ticket rule writes only allow-listed collections", () => {
		expect(idleTicketRule.writes).toEqual(["notifications", "support_replies"]);
		expect(() => assertRuleSafe(idleTicketRule)).not.toThrow();
	});

	test("no rule deletes from the staff votes or the role levels", () => {
		for (const rule of RETENTION_RULES) {
			const deletesFrom = [ruleCollection(rule), ...(rule.dependents ?? [])];
			expect(deletesFrom).not.toContain("ban_reviews");
			expect(deletesFrom).not.toContain("role_levels");
		}
	});

	test("a rule on any other collection, or deleting from or writing to one, throws", async () => {
		const others = [
			...modelCollections().filter((name) => !SWEPT_COLLECTIONS.has(name)),
			"forum_posts_archive",
		];
		expect(others.length).toBeGreaterThan(50);
		for (const name of others) {
			const message = new RegExp(
				`^retention: ${name} is (${NOT_ALLOWED}|protected and never swept)$`
			);
			expect(() => assertRuleSafe(ruleOn(name))).toThrow(message);
			expect(() => assertRuleSafe(ruleDeletingFrom(name))).toThrow(message);
			expect(() => assertRuleSafe(ruleWriting(name))).toThrow(message);
		}
		await expect(
			runRetention({ mode: "count", rules: [ruleOn("chat_signals")] })
		).rejects.toThrow(`retention: chat_signals is ${NOT_ALLOWED}`);
		await expect(
			runRetention({ mode: "delete", rules: [ruleWriting("user")] })
		).rejects.toThrow(`retention: user is ${NOT_ALLOWED}`);
	});
});

describe("deny-list, the second check", () => {
	test("accounts, sessions, bans, ledger and payments are protected", () => {
		for (const name of [
			"user",
			"account",
			"session",
			"bans",
			"ledger_entries",
			"payment_orders",
			"plus_subscriptions",
			"startup_orders",
			"profiles",
		]) {
			expect(PROTECTED_COLLECTIONS.has(name)).toBe(true);
			expect(SWEPT_COLLECTIONS.has(name)).toBe(false);
		}
	});

	test("a protected collection stays refused even if it is put on the allow-list", async () => {
		const allow = SWEPT_COLLECTIONS as Set<string>;
		const onBans: RetentionRule = { ...chatMessageRule, model: BanModel };
		try {
			allow.add("bans");
			allow.add("ledger_entries");
			expect(() => assertRuleSafe(onBans)).toThrow("bans is protected");
			expect(() => assertRuleSafe(ruleDeletingFrom("ledger_entries"))).toThrow(
				"ledger_entries is protected"
			);
			expect(() => assertRuleSafe(ruleWriting("bans"))).toThrow(
				"bans is protected"
			);
			await expect(
				runRetention({ mode: "count", rules: [onBans] })
			).rejects.toThrow("bans is protected");
		} finally {
			allow.delete("bans");
			allow.delete("ledger_entries");
		}
	});
});
