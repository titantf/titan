// HTTP harness for route tests of the list searches: the app, signed-in test
// players (user + profile + session cookie) and a JSON GET. Import it only
// after the test file has set `DATABASE_URL` (the app reads it on import).
import { createHmac } from "node:crypto";

export interface TestUser {
	cookie: string;
	id: string;
	name: string;
	steamId: string;
}

export async function routeHarness() {
	const { mongoose, ProfileModel } = await import("@hype/db");
	const { createApp } = await import("../app");
	const { auth } = await import("../services");
	const { ENV } = await import("../env.server");
	const app = createApp();
	const { origin } = new URL(ENV.BETTER_AUTH_URL);
	let seq = 0;

	/** A player with a profile named `name` and a live session. */
	async function makeUser(
		name = `player-${seq + 1}`,
		role = "user"
	): Promise<TestUser> {
		seq += 1;
		const ctx = await auth.$context;
		const steamId = `76561198${String(400_000_000 + seq)}`;
		const user = await ctx.internalAdapter.createUser(
			{
				email: `${steamId}@steam.invalid`,
				emailVerified: false,
				name,
				role,
				steamId,
			},
			{ method: "admin" }
		);
		await ProfileModel.collection.insertOne({
			activityStreak: 0,
			gems: 0,
			name,
			steamId,
			userId: new mongoose.Types.ObjectId(user.id),
		});
		const session = await ctx.internalAdapter.createSession(user.id);
		const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
			.update(session.token)
			.digest("base64");
		return {
			cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
			id: user.id,
			name,
			steamId,
		};
	}

	/** GET `path` (as `user` when given): status and parsed JSON body. */
	async function get<T>(
		path: string,
		user?: TestUser
	): Promise<{ body: T; status: number }> {
		const headers: Record<string, string> = { origin };
		if (user) {
			headers.cookie = user.cookie;
		}
		const res = await app.request(path, { headers });
		return { body: (await res.json()) as T, status: res.status };
	}

	return { app, get, makeUser, origin };
}
