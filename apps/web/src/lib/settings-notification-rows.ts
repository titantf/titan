/**
 * The rows of the Email, Notifications (#1532) and What's new (#1559) cards of
 * the General settings, for the settings search (./settings-index.ts).
 * React-free.
 */
export interface SettingsRow {
	/** The element to scroll to: the row, else its card. */
	anchor?: string;
	description?: string;
	label: string;
}

export const NOTIFICATION_ROWS: readonly SettingsRow[] = [
	{
		anchor: "setting-browser-notifications",
		description:
			"Browser notifications, also when Titan is closed. On iPhone and iPad, from the home screen.",
		label: "This browser",
	},
	{
		anchor: "setting-launcher-notifications",
		description: "Windows notifications, also while the launcher is minimized.",
		label: "Launcher",
	},
	{
		anchor: "setting-launcher-quiet",
		description: "The launcher shows nothing until you close the game.",
		label: "Quiet while a game runs",
	},
	{
		anchor: "setting-phone-notifications",
		description: "Push notifications of the phone app.",
		label: "Phone app",
	},
	{
		anchor: "notification-topics",
		description:
			"Turn off one kind of notification: trading, market, forum, support and more.",
		label: "About what",
	},
	{
		anchor: "setting-message-text",
		description:
			"Show what somebody wrote to you in notifications of the browser and the launcher.",
		label: "Show message text",
	},
	{
		anchor: "setting-event-reminders",
		description:
			"A notification 30 minutes before an event you answered Going or Maybe.",
		label: "Event reminders",
	},
	{
		anchor: "setting-storm-reminders",
		description: "A notification 10 minutes before each Overcharge Storm.",
		label: "Storm reminders",
	},
	{
		anchor: "setting-new-votes",
		description:
			"In the bell when a community vote opens, or when someone you follow posts a poll in the forum.",
		label: "New votes",
	},
	{
		anchor: "setting-vote-results",
		description: "In the bell when a vote or poll you voted in closes.",
		label: "Vote results",
	},
	{
		anchor: "setting-wishlist-sale",
		description: "A notification when an item on your wishlist goes on sale.",
		label: "Wishlist sales",
	},
	{
		anchor: "setting-wishlist-back",
		description:
			"A notification when the shop sells an item on your wishlist again.",
		label: "Back in the shop",
	},
	{
		anchor: "setting-guild-giveaways",
		description:
			"A notification when a member of your guild starts a giveaway for members only.",
		label: "Guild giveaways",
	},
];

export const EMAIL_ROWS: readonly SettingsRow[] = [
	{
		description: "Receipts, account activity and recaps from us.",
		label: "Address",
	},
	{
		anchor: "setting-email-account",
		description:
			"Gifts, trade offers and completed trades, market sales and support replies.",
		label: "Account activity",
	},
	{
		anchor: "setting-email-recap",
		description: "Your monthly recap, season results and birthday mail.",
		label: "Recaps",
	},
	{
		anchor: "setting-email-news",
		description: "Site news and major updates.",
		label: "News",
	},
	{
		anchor: "setting-email-digest",
		description: "One email a day with the notifications you have not read.",
		label: "Daily digest",
	},
	{
		anchor: "email-types",
		description:
			"Turn off email for one kind of notification: trading, market, forum, support and more.",
		label: "Email by notification type",
	},
];

/** One row for the whole card: it has a switch for every part of the site. */
export const NEWS_ROWS: readonly SettingsRow[] = [
	{
		description:
			"The numbers beside each page: contracts, shop, trade offers, sales, arcade, giveaways, events, guilds, private messages, workshop, votes, weapon votes, updates and more.",
		label: "What's new",
	},
];
