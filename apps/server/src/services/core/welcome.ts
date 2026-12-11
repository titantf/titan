// The welcome a player gets on their first sign-in (Better Auth's Steam
// plugin, `onFirstSignIn` in ../../services.ts). The old site mailed "Welcome
// to <app>, thanks for signing up!" when an account was created (TitanApi
// EmailNewUser); Steam gives hype no email address, so this is an in-app
// notification. Once per player: the hook runs only on the sign-in that
// created the player's Steam login (unique per SteamID), and a welcome that
// is already there is not written again.
import { NotificationModel } from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { SITE_NAME } from "../../lib/site";
import { notify } from "./notifications";

export const WELCOME_TYPE = "account.welcome";

export const WELCOME_COPY = {
	href: "/settings/general",
	message:
		"Thanks for signing up! Trades, replies, rewards and announcements show up here. Set up your profile in Settings.",
	title: `Welcome to ${SITE_NAME}`,
} as const;

export type WelcomeResult = "created" | "exists" | "failed";

/**
 * Write the welcome notification. Never throws: sign-in must not fail
 * because of it, so an error is logged and answered with "failed".
 */
export async function welcomeNewPlayer(userId: string): Promise<WelcomeResult> {
	try {
		if (
			await NotificationModel.exists({
				recipientId: userId,
				type: WELCOME_TYPE,
			})
		) {
			return "exists";
		}
		await notify({
			href: WELCOME_COPY.href,
			message: WELCOME_COPY.message,
			// A new account has no device registered: in-app only.
			push: false,
			recipientId: userId,
			title: WELCOME_COPY.title,
			type: WELCOME_TYPE,
		});
		return "created";
	} catch (error) {
		// A warning, like a failed email enqueue: the sign-in itself succeeded.
		logEvent("warn", { action: "account.welcome_failed", userId }, error);
		return "failed";
	}
}
