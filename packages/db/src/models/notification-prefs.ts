// Notification preferences: the `notificationPrefs` part of a profile (./core.ts).
import { PUSH_CATEGORIES, type PushCategory } from "@hype/contracts/push";
import { Schema } from "mongoose";

/**
 * One switch per category (NOTIFICATION_CATEGORIES), shared by the phone app,
 * browsers and the launcher (#1532). Quiet hours are minutes after local
 * midnight in `settings.timezone` (empty: `quietHours.timezone`, UTC).
 */
const pushCategoriesSchema = new Schema(
	Object.fromEntries(
		PUSH_CATEGORIES.map((c) => [c, { default: true, type: Boolean }])
	) as Record<PushCategory, { default: true; type: BooleanConstructor }>,
	{ _id: false }
);

export const notificationPrefsSchema = new Schema(
	{
		/**
		 * The Activity switch, once the player set it. It starts off (#1532),
		 * and `categories.activity` was stored as `true` on every profile, so a
		 * choice could not be told from that default there.
		 */
		activity: { type: Boolean },
		categories: { default: () => ({}), type: pushCategoriesSchema },
		/** "Event starting soon" for events you RSVP'd to (in-app and push). */
		eventReminders: { default: true, type: Boolean },
		/** A guild-only giveaway started in their guild (#6337). */
		guildGiveaways: { default: true, type: Boolean },
		/** Notifications of the launcher (#1532). */
		launcher: { default: true, type: Boolean },
		launcherQuietInGame: { default: true, type: Boolean },
		/** New community votes, and polls of players they follow (#262). */
		newVotes: { default: true, type: Boolean },
		/** The phone app. */
		push: { default: true, type: Boolean },
		quietHours: {
			default: () => ({}),
			type: new Schema(
				{
					enabled: { default: false, type: Boolean },
					end: { default: 8 * 60, max: 1439, min: 0, type: Number },
					start: { default: 22 * 60, max: 1439, min: 0, type: Number },
					timezone: { default: "", type: String },
				},
				{ _id: false }
			),
		},
		/** Browser and launcher notifications repeat what somebody wrote. */
		showPrivateText: { default: false, type: Boolean },
		/**
		 * "Overcharge Storm soon" (#1973): only stored once the player set it, so
		 * the index holds nobody else.
		 */
		stormReminders: { index: true, sparse: true, type: Boolean },
		/** The result of a vote or poll they voted in (#262). */
		voteResults: { default: true, type: Boolean },
		/** An item on their wishlist is in the shop again, or on sale (#4987). */
		wishlistBack: { default: true, type: Boolean },
		wishlistSale: { default: true, type: Boolean },
	},
	{ _id: false }
);
