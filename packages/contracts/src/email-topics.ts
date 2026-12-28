// Player email preferences (Settings → General → Email, /email/unsubscribe).
// Two kinds of switch: mail groups (account activity, recaps, news, the daily
// digest) and one switch per notification category (`@hype/contracts/push`),
// which covers the instant mail of that category and its section of the
// digest. Every switch has its own one-click unsubscribe link.
// No zod here, so pages can read it: the schema is in email-prefs.ts.
import { PUSH_CATEGORIES, type PushCategory } from "./push-limits";

/** Mail groups with their own switch. */
export const EMAIL_CATEGORIES = ["account", "recap", "news", "digest"] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

/** Groups that stay off until the player turns them on. */
export const OPT_IN_EMAIL_CATEGORIES: readonly EmailCategory[] = [
	"digest",
	"news",
];

/** Notification categories, each with an email switch (default on). */
export const EMAIL_TOPICS = PUSH_CATEGORIES;
export type EmailTopic = PushCategory;

/** Everything one unsubscribe link can turn off. */
export const EMAIL_UNSUBSCRIBE_TARGETS = [
	...EMAIL_CATEGORIES,
	...EMAIL_TOPICS,
] as const;
export type EmailUnsubscribeTarget = EmailCategory | EmailTopic;

export const isEmailUnsubscribeTarget = (
	value: string
): value is EmailUnsubscribeTarget =>
	(EMAIL_UNSUBSCRIBE_TARGETS as readonly string[]).includes(value);

export const EMAIL_CATEGORY_LABELS: Record<
	EmailCategory,
	{ description: string; label: string }
> = {
	account: {
		description:
			"Gifts, trade offers and completed trades, market sales and support replies, as they happen.",
		label: "Account activity",
	},
	digest: {
		description:
			"One email a day at 08:00 your time with the notifications you have not read, grouped by category.",
		label: "Daily digest",
	},
	news: { description: "Site news and major updates.", label: "News" },
	recap: {
		description: "Your monthly recap, season results and birthday mail.",
		label: "Recaps",
	},
};

export const EMAIL_TOPIC_LABELS: Record<
	EmailTopic,
	{ description: string; label: string }
> = {
	activity: { description: "Comments, likes and mentions", label: "Activity" },
	casino: { description: "Results of your arcade games", label: "Arcade" },
	forum: { description: "Replies to your threads and posts", label: "Forum" },
	items: {
		description: "Items that reach you while you are away",
		label: "Items",
	},
	market: { description: "Sales and purchases on the market", label: "Market" },
	store: { description: "Purchases, gifts and rewards", label: "Store" },
	support: { description: "Replies to your support tickets", label: "Support" },
	system: { description: "Account and security notices", label: "System" },
	team: {
		description: "Messages, friend requests and invites",
		label: "Team",
	},
	trading: {
		description: "Trade offers sent to you and their results",
		label: "Trading",
	},
};

/** Lower-case name of what a link turns off ("trading emails"). */
export function emailTargetName(target: EmailUnsubscribeTarget): string {
	if (target === "digest") {
		return "the daily digest";
	}
	if ((EMAIL_CATEGORIES as readonly string[]).includes(target)) {
		return `${EMAIL_CATEGORY_LABELS[target as EmailCategory].label.toLowerCase()} emails`;
	}
	return `${EMAIL_TOPIC_LABELS[target as EmailTopic].label.toLowerCase()} emails`;
}

/** `GET /api/core/settings/email` → 200 (also every settings POST/PATCH). */
export interface EmailStatus {
	/** The contact email from Settings (empty when none is set). */
	address: string;
	/** Mail groups that are on. */
	categories: Record<EmailCategory, boolean>;
	/** A code was sent to this address and has not expired. */
	codePending: boolean;
	/** False when the site has no mail provider configured. */
	sendingEnabled: boolean;
	/** Notification categories whose email is on. */
	topics: Record<EmailTopic, boolean>;
	verified: boolean;
}
