// Discord and GitHub only link to a signed-in Steam account: they never sign
// anyone in or create an account. Loaded by steam.test.ts, which owns the
// database and the stubs (see harness.ts).
import { describe, expect, test } from "bun:test";

import { mongoose } from "@hype/db";

import { OAUTH_TOKEN_FIELDS } from "../src/lib/oauth-tokens";

import {
	AUTH,
	auth,
	BASE,
	begin,
	callback,
	cookiesOf,
	countGithubAccounts,
	githubCallback,
	linkedCalls,
	STEAM_ID,
} from "./harness";

/** One more GitHub link by the STEAM_ID player, up to GitHub's answer. */
async function linkGithubAgain(code: string) {
	const session = cookiesOf(await callback(await begin("/after")));
	const start = await auth.handler(
		new Request(`${AUTH}/link-social`, {
			body: JSON.stringify({
				callbackURL: "/after",
				errorCallbackURL: "/settings/connections?tab=links",
				provider: "github",
			}),
			headers: {
				"content-type": "application/json",
				cookie: session,
				origin: BASE,
			},
			method: "POST",
		})
	);
	expect(start.status).toBe(200);
	const { url } = (await start.json()) as { url: string };
	return githubCallback(url, code, `${session}; ${cookiesOf(start)}`);
}

/** Called by steam.test.ts after its own cases, which need a fresh database. */
export function linkedAccountCases() {
	describe("linked accounts (Discord, GitHub)", () => {
		test("Discord and GitHub can't be used to sign in", async () => {
			const answers = await Promise.all(
				["github", "discord"].map((provider) =>
					auth.handler(
						new Request(`${AUTH}/sign-in/social`, {
							body: JSON.stringify({ callbackURL: "/after", provider }),
							headers: { "content-type": "application/json", origin: BASE },
							method: "POST",
						})
					)
				)
			);
			for (const res of answers) {
				expect(res.status).toBe(404);
				expect(res.headers.get("location")).toBeNull();
			}
		});

		test("a signed-in player links GitHub (read:user only) and keeps their Steam account", async () => {
			const signIn = await callback(await begin("/after"));
			const session = cookiesOf(signIn);
			expect(session).toContain("hype.session_token");
			const ctx = await auth.$context;
			const steam = await ctx.internalAdapter.findAccountByKey({
				accountId: STEAM_ID,
				providerId: "steam",
			});
			const users = () =>
				mongoose.connection.collection("user").countDocuments();
			const usersBefore = await users();
			linkedCalls.length = 0;

			const start = await auth.handler(
				new Request(`${AUTH}/link-social`, {
					body: JSON.stringify({ callbackURL: "/after", provider: "github" }),
					headers: {
						"content-type": "application/json",
						cookie: session,
						origin: BASE,
					},
					method: "POST",
				})
			);
			expect(start.status).toBe(200);
			const { url } = (await start.json()) as { url: string };
			const authorize = new URL(url);
			expect(authorize.origin).toBe("https://github.com");
			// The public profile only: no email, no repositories.
			expect(authorize.searchParams.get("scope")).toBe("read:user");
			expect(authorize.searchParams.get("redirect_uri")).toBe(
				`${AUTH}/callback/github`
			);

			const done = await githubCallback(
				url,
				"code-4242",
				`${session}; ${cookiesOf(start)}`
			);
			expect(done.status).toBe(302);
			expect(done.headers.get("location")).toBe("/after");
			const linked = await ctx.internalAdapter.findAccountByKey({
				accountId: "4242",
				providerId: "github",
			});
			expect(linked?.userId).toBe(steam?.userId ?? "");
			// The login is kept for the profile chip.
			const row = await mongoose.connection
				.collection("account")
				.findOne({ accountId: "4242", providerId: "github" });
			expect(row?.username).toBe("octo-link");
			// Only the id and the login are kept: no provider token is stored.
			for (const field of OAUTH_TOKEN_FIELDS) {
				expect({ field, value: row?.[field] ?? null }).toEqual({
					field,
					value: null,
				});
			}
			expect(JSON.stringify(row)).not.toContain("gho-");
			expect(linkedCalls).toEqual([
				{ providerId: "github", userId: String(steam?.userId) },
			]);
			// No second user: GitHub joined the Steam account.
			expect(await users()).toBe(usersBefore);
		});

		test("a later change of a linked account stores no token and leaves the other fields alone", async () => {
			const ctx = await auth.$context;
			const accounts = mongoose.connection.collection("account");
			const key = { accountId: "4242", providerId: "github" };
			const linked = await ctx.internalAdapter.findAccountByKey(key);
			// A row from before tokens stopped being stored.
			await accounts.updateOne(key, { $set: { accessToken: "gho-old" } });

			await ctx.internalAdapter.updateAccount(linked?.id ?? "", {
				scope: "read:user",
			});
			expect((await accounts.findOne(key))?.accessToken).toBe("gho-old");

			await ctx.internalAdapter.updateAccount(linked?.id ?? "", {
				accessToken: "gho-new",
				refreshToken: "ghr-new",
				scope: "read:user",
			});
			const row = await accounts.findOne(key);
			expect(row?.accessToken ?? null).toBeNull();
			expect(row?.refreshToken ?? null).toBeNull();
			expect(row?.scope).toBe("read:user");
			expect(row?.username).toBe("octo-link");
		});

		test("a second GitHub account is refused, the linked one can be linked again", async () => {
			linkedCalls.length = 0;
			const second = await linkGithubAgain("code-5151");
			expect(second.status).toBe(302);
			expect(second.headers.get("location")).toBe(
				"/settings/connections?tab=links&error=link_second_account"
			);
			expect(await countGithubAccounts("5151")).toBe(0);
			expect(await countGithubAccounts("4242")).toBe(1);
			expect(linkedCalls).toEqual([]);

			const same = await linkGithubAgain("code-4242");
			expect(same.status).toBe(302);
			expect(same.headers.get("location")).toBe("/after");
			expect(await countGithubAccounts("4242")).toBe(1);
		});

		test("a player who already holds two keeps both and can link either again", async () => {
			const accounts = mongoose.connection.collection("account");
			const first = await accounts.findOne({
				accountId: "4242",
				providerId: "github",
			});
			const now = new Date();
			const { insertedId } = await accounts.insertOne({
				accountId: "5151",
				createdAt: now,
				providerId: "github",
				updatedAt: now,
				userId: first?.userId,
			});
			try {
				const again = await linkGithubAgain("code-5151");
				expect(again.headers.get("location")).toBe("/after");
				expect(await countGithubAccounts("5151")).toBe(1);
				expect(await countGithubAccounts("4242")).toBe(1);
			} finally {
				await accounts.deleteOne({ _id: insertedId });
			}
		});

		test("a GitHub round trip that is not a link creates no account and signs no one in", async () => {
			// Reachable only from the server (the HTTP route is closed above): a
			// second lock in case it ever opens.
			const { headers, response } = await auth.api.signInSocial({
				body: { callbackURL: "/after", provider: "github" },
				headers: new Headers({ origin: BASE }),
				returnHeaders: true,
			});
			const started = new Response(null, { headers });
			const res = await githubCallback(
				response.url ?? "",
				"code-5151",
				cookiesOf(started)
			);
			expect(res.status).toBe(302);
			expect(
				new URL(res.headers.get("location") ?? "", BASE).searchParams.get(
					"error"
				)
			).toBe("signup_disabled");
			expect(res.headers.get("set-cookie") ?? "").not.toContain(
				"session_token"
			);
			expect(await countGithubAccounts("5151")).toBe(0);
			expect(
				await mongoose.connection
					.collection("user")
					.countDocuments({ email: "stranger@example.com" })
			).toBe(0);
		});
	});
}
