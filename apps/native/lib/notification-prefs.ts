// Pure helpers for the push preferences screen (bun-tested).
import type {
	NotificationPreferences,
	PushCategory,
	UpdateNotificationPreferencesRequest,
} from "@hype/contracts/push";

export const CATEGORY_LABELS: Record<
	PushCategory,
	{ description: string; label: string }
> = {
	activity: { description: "Comments, likes and mentions", label: "Activity" },
	casino: {
		description: "Results of your arcade games",
		label: "Arcade",
	},
	forum: { description: "Replies to your threads and posts", label: "Forum" },
	items: {
		description: "Items, rewards and your tournament results",
		label: "Items",
	},
	market: { description: "Sales and purchases on the market", label: "Market" },
	store: { description: "Purchases, deliveries and Titan+", label: "Store" },
	support: { description: "Replies to your support tickets", label: "Support" },
	system: {
		description: "Account, invoice and security notices",
		label: "Titan",
	},
	team: {
		description:
			"Messages, friend requests, and party, guild and faction invites",
		label: "Team",
	},
	trading: {
		description: "Trade offers sent to you and their results",
		label: "Trading",
	},
};

/** Apply a PATCH body to cached preferences (the optimistic result). */
export function mergePreferences(
	prefs: NotificationPreferences,
	patch: UpdateNotificationPreferencesRequest
): NotificationPreferences {
	const categories = { ...prefs.categories };
	for (const [key, value] of Object.entries(patch.categories ?? {})) {
		if (typeof value === "boolean") {
			categories[key as PushCategory] = value;
		}
	}
	return {
		...prefs,
		categories,
		eventReminders: patch.eventReminders ?? prefs.eventReminders,
		guildGiveaways: patch.guildGiveaways ?? prefs.guildGiveaways,
		newVotes: patch.newVotes ?? prefs.newVotes,
		push: patch.push ?? prefs.push,
		quietHours: { ...prefs.quietHours, ...patch.quietHours },
		stormReminders: patch.stormReminders ?? prefs.stormReminders,
		voteResults: patch.voteResults ?? prefs.voteResults,
		wishlistBack: patch.wishlistBack ?? prefs.wishlistBack,
		wishlistSale: patch.wishlistSale ?? prefs.wishlistSale,
	};
}

/** IANA zone of the device (e.g. "Europe/Berlin"); "" when unknown. */
export function deviceTimeZone(): string {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
	} catch {
		return "";
	}
}
