import { createAuth } from "@hype/auth";
import { createDb, mongoose } from "@hype/db";
import { log } from "evlog";

import { ENV } from "./env.server";
import { authRateLimitStorage } from "./lib/auth-rate-limit";
import { logEvent } from "./lib/request-log";
import { welcomeNewPlayer } from "./services/core/welcome";
import { emailSendingEnabled } from "./services/email/config";

/** Lazy: the email outbox imports lib/http, which imports this file. */
const signInLink = () => import("./services/email/sign-in-link");

// Under `bun test` (NODE_ENV=test) autoIndex is off: a file that lets the app
// open the connection gets a clean database whose indexes are all built before
// its first write (src/testing/db.ts). A file that connected itself manages
// its database.
const testFileOwnsConnection =
	ENV.NODE_ENV === "test" && mongoose.connection.readyState === 1;
export const db = await createDb(ENV, { appName: "hype-server" });
if (ENV.NODE_ENV === "test" && !testFileOwnsConnection) {
	const { resetTestDatabase } = await import("@hype/db/testing");
	await resetTestDatabase();
}
export const auth = createAuth(ENV, db, [], {
	// Sign in with a one-time link to the confirmed contact email (#208).
	emailLink: {
		beforeSignIn: async (user) => (await signInLink()).beforeSignInLink(user),
		enabled: emailSendingEnabled,
		findAccount: async (email) => (await signInLink()).findSignInAccount(email),
		sendLink: async (link) => (await signInLink()).sendSignInLink(link),
	},
	// Better Auth's own lines (plugin errors such as a failed Polar webhook,
	// origin rejections) become structured events, on the request's wide
	// event when there is one.
	logger: {
		log: (level, message, ...args) => {
			if (level === "debug") {
				return;
			}
			// Better Auth reports client errors (bad origin, bad signature) at
			// `error`; server-side failures we care about (Polar fulfilment) have
			// their own error events, so these stay warnings.
			logEvent(
				level === "info" ? "info" : "warn",
				{
					action: "auth.log",
					auth: {
						level,
						args: args.length > 0 ? args.map(summarize).slice(0, 5) : undefined,
						message,
					},
				},
				args.find((a) => a instanceof Error)
			);
		},
	},
	// Login with Titan (#539): asked before a site learns who a player is.
	loginWithTitan: {
		loginGrant: async (grant) =>
			(await import("./services/oauth-apps/grants")).loginGrantAllowed(grant),
	},
	// A new GitHub link: check the Contributor badge now (in the background,
	// services/github/contributors.ts) instead of at the next 6-hour sync.
	// A new Discord link: the bot gives the Titan+ role on its next round
	// (services/discord-bot/role-nudge.ts).
	onAccountLinked: async ({ providerId, userId }) => {
		// A finished link, next to `auth.link_failed` (#786).
		log.info({ action: "auth.linked", provider: providerId, userId });
		if (providerId === "github") {
			const { syncContributorAfterLink } = await import(
				"./services/github/contributors"
			);
			syncContributorAfterLink(userId);
		}
		if (providerId === "discord") {
			const { checkRolesOfUserNow } = await import(
				"./services/discord-bot/role-nudge"
			);
			await checkRolesOfUserNow(userId);
		}
	},
	// The welcome notification, once per player (services/core/welcome.ts).
	onFirstSignIn: async ({ user }) => {
		await welcomeNewPlayer(user.id);
	},
	rateLimitStorage: authRateLimitStorage,
});

function summarize(value: unknown): unknown {
	if (value instanceof Error) {
		return { message: value.message, name: value.name };
	}
	if (typeof value === "string") {
		return value.slice(0, 500);
	}
	return typeof value === "object" ? "[object]" : value;
}
