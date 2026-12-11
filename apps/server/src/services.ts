import { createAuth } from "@hype/auth";
import { createDb, mongoose } from "@hype/db";

import { ENV } from "./env.server";
import { logEvent } from "./lib/request-log";
import { welcomeNewPlayer } from "./services/core/welcome";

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
	// The welcome notification, once per player (services/core/welcome.ts).
	onFirstSignIn: async ({ user }) => {
		await welcomeNewPlayer(user.id);
	},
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
