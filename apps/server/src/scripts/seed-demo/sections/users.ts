// Users: Better Auth user + steam account (internal adapter, like a Steam
// sign-in), Profile via the sign-in hook (`ensureProfile`), staff via the
// RoleGrant sync + /api/admin/staff, settings via /api/core/settings/*,
// balances via /api/admin/users/:id/balance, Titan+ via the admin grant.
import { ensureProfile } from "@hype/auth/lib/profile";
import { ProfileModel, RoleGrantModel, UserModel } from "@hype/db";
import { credit } from "@hype/db/lib/wallet";

import { ENV } from "../../../env.server";
import { auth } from "../../../services";
import { syncRoleGrant } from "../../../services/core/roles";
import { mintSession } from "../../lib/test-session";
import { daysAgo, rng, type Seeder, type SeedUser } from "../context";
import { DEMO_PEOPLE, demoAvatar, demoSteamId } from "../data";

/** Sessions minted for the seed run (revoked at the end). */
export const seedSessionTokens: string[] = [];

async function ensureUser(index: number) {
	const person = DEMO_PEOPLE[index];
	if (!person) {
		throw new Error(`No demo person #${index}`);
	}
	const steamId = demoSteamId(index);
	const ctx = await auth.$context;
	const adapter = ctx.internalAdapter;
	const avatar = demoAvatar(index);
	const account = await adapter.findAccountByKey({
		accountId: steamId,
		providerId: "steam",
	});
	let userId = account?.userId;
	if (!userId) {
		const user = await adapter.createUser(
			{
				email: `${steamId}@steam.invalid`,
				emailVerified: false,
				image: avatar,
				name: person.name,
				steamId,
			},
			{ method: "steam" }
		);
		await adapter.createAccount({
			accountId: steamId,
			providerId: "steam",
			userId: user.id,
		});
		userId = user.id;
	}
	// Demo players are adults who already answered the age check (POST
	// /api/core/age): without it every seeded call is refused.
	const now = new Date();
	await UserModel.updateOne(
		{ _id: userId, ageBracket: null },
		{
			$set: {
				adultConfirmedAt: now,
				ageBracket: "18plus",
				ageConfirmedAt: now,
			},
		}
	);
	// The Steam sign-in hook (same call a real login makes).
	await ensureProfile({
		steamId,
		summary: {
			avatarfull: avatar,
			loccountrycode: person.country,
			personaname: person.name,
		},
		user: { id: userId, image: avatar, name: person.name },
	} as Parameters<typeof ensureProfile>[0]);
	return { person, steamId, userId: String(userId) };
}

async function sessionFor(
	key: string,
	userId: string,
	meta: Omit<SeedUser, "cookie" | "id" | "key">
): Promise<SeedUser> {
	const minted = await mintSession(auth, userId, ENV.BETTER_AUTH_SECRET);
	seedSessionTokens.push(minted.token);
	return { ...meta, cookie: minted.header, id: userId, key };
}

/** Create (or find) every demo user and open a seed session for each. */
export async function loadUsers(s: Seeder): Promise<void> {
	for (let i = 0; i < DEMO_PEOPLE.length; i += 1) {
		const { person, steamId, userId } = await ensureUser(i);
		const user = await UserModel.findById(userId, {
			banned: 1,
			role: 1,
		}).lean();
		// The seed bans one of them: a later run cannot sign that account in.
		if (user?.banned) {
			continue;
		}
		const role = (user?.role as SeedUser["role"] | undefined) ?? "user";
		s.users.set(
			person.key,
			await sessionFor(person.key, userId, {
				name: person.name,
				role: person.role === "root" ? "root" : role,
				steamId,
			})
		);
	}
}

/** Staff, profiles, balances, Titan+, presence. */
export async function seedUsers(s: Seeder): Promise<void> {
	const r = rng("users");
	const [rootPerson] = DEMO_PEOPLE;
	const root = s.user("root");
	// Root: RoleGrant 'z' is the source of truth for staff roles.
	await RoleGrantModel.updateOne(
		{ steamId: root.steamId },
		{
			$set: { flags: "z", immunity: 99, nickname: rootPerson?.name ?? "" },
			$setOnInsert: { userId: root.id },
		},
		{ upsert: true }
	);
	await syncRoleGrant(root.steamId, new Date(), { authoritative: true });
	root.role = "root";

	// Admins + mods through the root staff console.
	for (const person of DEMO_PEOPLE) {
		if (person.role === "user" || person.role === "root") {
			continue;
		}
		const u = s.user(person.key);
		await s.call(root, "PUT", `/admin/staff/${u.id}`, {
			nickname: person.name,
			role: person.role,
		});
		u.role = person.role;
	}

	// Joined dates spread over ~3 years, last seen within the month.
	for (const [i, person] of DEMO_PEOPLE.entries()) {
		const u = s.user(person.key);
		const joinedAt = daysAgo(30 + ((i * 37) % 1100));
		await UserModel.updateOne({ _id: u.id }, { $set: { createdAt: joinedAt } });
		// Game-sourced fields (written by the game plugins in production).
		await ProfileModel.updateOne(
			{ userId: u.id },
			{
				$set: {
					activityStreak: r.int(0, 40),
					joinedAt,
					lastPlayedAt: daysAgo(r.next() * 20),
					lastSeenWebAt: daysAgo(r.next() * 5),
					score: r.int(500, 250_000),
					"stats.assists": r.int(100, 9000),
					"stats.deaths": r.int(200, 15_000),
					"stats.kills": r.int(300, 30_000),
					"stats.questsCompleted": r.int(0, 120),
					"stats.robotKills": r.int(0, 80_000),
					"stats.roundsWon": r.int(5, 2000),
					"stats.speedDodgeball": r.int(0, 3000),
					"stats.srDodgeball": r.int(800, 2400),
				},
			}
		);
	}

	// Profile settings through the settings API (as each user).
	for (const person of DEMO_PEOPLE) {
		const u = s.user(person.key);
		await s.attempt(u, "PATCH", "/core/settings/general", {
			bio: person.bio,
			statusText: person.status,
			timezone: "UTC",
			username: person.username,
		});
		await s.attempt(u, "POST", "/core/setup/complete");
		if (person.role !== "user" || Number(person.key.slice(1)) % 3 === 2) {
			const accountId = BigInt(u.steamId) - 76_561_197_960_265_728n;
			await s.attempt(u, "PATCH", "/core/settings/privacy", {
				tradeUrl: `https://steamcommunity.com/tradeoffer/new/?partner=${accountId}&token=Demo${person.key}`,
			});
		}
	}

	// Balances: root grants credits/gems/lucky coins/tokens (ledger + audit log).
	const rootUser = s.user("root");
	for (const [i, person] of DEMO_PEOPLE.entries()) {
		const u = s.user(person.key);
		const credits = 2000 + ((i * 7919) % 120_000);
		const gems = 500 + ((i * 3571) % 40_000);
		const lucky = (i * 13) % 200;
		const tokens = (i * 7) % 60;
		if (u.key === "root") {
			const opts = { reason: "seed.demo", ref: { type: "Seed" } };
			await credit(u.id, "credits", 500_000, opts);
			await credit(u.id, "gems", 100_000, opts);
			continue;
		}
		for (const [currency, amount] of [
			["credits", credits],
			["gems", gems],
			["luckycoins", lucky],
			["tokens", tokens],
		] as const) {
			if (amount > 0) {
				await s.call(rootUser, "POST", `/admin/users/${u.id}/balance`, {
					amount,
					currency,
					note: "Demo starting balance",
				});
			}
		}
	}

	// Titan+ for staff and every 4th player (donation rows + plusUntil).
	for (const [i, person] of DEMO_PEOPLE.entries()) {
		if (i === 0 || !(person.role !== "user" || i % 4 === 0)) {
			continue;
		}
		await s.attempt(rootUser, "POST", "/commerce/admin/plus", {
			amountCents: 500 * (1 + (i % 3)),
			currency: "USD",
			months: 1 + (i % 6),
			steamId: s.user(person.key).steamId,
		});
	}
	// Titan+ cosmetics for a couple of supporters.
	for (const key of ["u04", "u08", "u12"]) {
		await s.attempt(s.user(key), "PATCH", "/core/settings/plus", {
			customTitle: "Supporter",
			customTitleColor: "#f59e0b",
			nameColor: "#22c55e",
			trailColor: "#3b82f6",
			trailType: 1,
		});
	}
}
