// Settings > Connections (legacy settings_connections): Steam, the account
// itself, and the Discord and GitHub accounts linked to it. Linking happens
// through Better Auth's /link-social; showing, the Contributor title choice
// and unlinking happen here, so they also refresh the Contributor icon in game
// and the public medals.
import { linkedProvidersEnabled } from "@hype/auth";
import { showsInChat } from "@hype/contracts/chat-discord";
import { contributorLevelFor } from "@hype/contracts/contributor-levels";
import {
	CONTRIBUTOR_TITLE_MODES,
	contributorTitleMode,
	LINKED_ACCOUNT_PROVIDERS,
	LINKED_ACCOUNT_SHOWN_BY_DEFAULT,
	type LinkedAccountProvider,
} from "@hype/contracts/linked-accounts";
import { AccountModel, mongoose } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../../env.server";
import {
	type AppEnv,
	badRequest,
	currentUser,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { checkRolesOfDiscord } from "../../services/discord-bot/role-nudge";
import { forgetPlayerMedals } from "../../services/medals/player";
import {
	dropDiscordRelays,
	dropUnaskedRelays,
} from "../../services/support/relay-drop";
import { refreshGameTitles } from "../../services/titles/game-tag";
import { handSetLevelOf } from "../../services/titles/role-level-rows";
import { syncRoleTitlesSoon } from "../../services/titles/role-sync-soon";

/** Discord or GitHub; Steam is the account itself and never unlinks. */
const connectionParam = z.object({
	provider: z.enum(LINKED_ACCOUNT_PROVIDERS, {
		error: "Only Discord and GitHub links can change; Steam can't be unlinked",
	}),
});
const connectionsLimit = rateLimit({
	key: "core.connections",
	max: 30,
	windowMs: 10 * 60_000,
});

/** What others see of a GitHub link follows a change of it at once. */
async function refreshContributor(user: {
	id: string;
	steamId?: unknown;
}): Promise<void> {
	forgetPlayerMedals(user.id);
	await refreshGameTitles([user.steamId as string | undefined]);
}

export const connectionsRoutes = new Hono<AppEnv>()
	/**
	 * GET /api/core/settings/connections → Steam (permanent) and the linked
	 * Discord and GitHub accounts. A provider without OAuth keys on this server
	 * is reported as not enabled (the page hides its row unless already linked).
	 */
	.get("/connections", requireUser, async (c) => {
		const user = currentUser(c);
		const accounts = await AccountModel.find({ userId: user.id })
			.select({
				accountId: 1,
				contributions: 1,
				contributionsSyncedAt: 1,
				contributorTitle: 1,
				createdAt: 1,
				githubCompletedIssues: 1,
				githubMergedPrs: 1,
				messageMe: 1,
				providerId: 1,
				shareRank: 1,
				showInChat: 1,
				showOnProfile: 1,
				username: 1,
			})
			.lean();
		const enabled = linkedProvidersEnabled(ENV);
		const linked = (provider: LinkedAccountProvider) => {
			const row = accounts.find((a) => a.providerId === provider);
			return row
				? {
						row,
						view: {
							accountId: row.accountId,
							linkedAt: row.createdAt.toISOString(),
							showOnProfile:
								row.showOnProfile ?? LINKED_ACCOUNT_SHOWN_BY_DEFAULT[provider],
							username: row.username ?? null,
						},
					}
				: null;
		};
		const discord = linked("discord");
		const github = linked("github");
		const steam = accounts.find((a) => a.providerId === "steam");
		// A badge comes from commits, or from a level alone (#676, #1431).
		const contributor =
			github !== null &&
			((github.row.contributions ?? []).length > 0 ||
				contributorLevelFor({
					completedIssues: github.row.githubCompletedIssues ?? 0,
					mergedPrs: github.row.githubMergedPrs ?? 0,
				}) !== null ||
				(await handSetLevelOf(
					"contributor",
					new mongoose.Types.ObjectId(user.id)
				)) > 0);
		return c.json({
			discord: discord
				? {
						...discord.view,
						messageMe: discord.row.messageMe === true,
						showInChat: showsInChat(discord.row),
					}
				: null,
			discordEnabled: enabled.discord,
			github: github
				? {
						...github.view,
						contributions: (github.row.contributions ?? []).map((r) => ({
							commits: r.commits,
							repo: r.repo,
						})),
						contributor,
						contributorTitle: contributorTitleMode(github.row.contributorTitle),
						syncedAt: github.row.contributionsSyncedAt?.toISOString() ?? null,
					}
				: null,
			githubEnabled: enabled.github,
			steam: {
				linkedAt: steam?.createdAt.toISOString() ?? null,
				steamId:
					(user.steamId as string | undefined) ?? steam?.accountId ?? null,
			},
		});
	})
	/**
	 * PATCH /api/core/settings/connections/:provider { showOnProfile?,
	 * contributorTitle?, messageMe?, showInChat? } → show or hide a linked Discord or GitHub
	 * account on the public profile; on GitHub also where a Contributor wears
	 * the title, on Discord also whether the bot may message the player and
	 * whether their messages in the Discord chat channel show them as a player.
	 */
	.patch(
		"/connections/:provider",
		describe({
			description:
				"Show or hide a linked Discord or GitHub account on your public profile. On GitHub, contributorTitle sets where a Contributor wears the title: auto (when no other title is held), always, or off. On Discord, messageMe lets the bot send you a direct message about a guild invite (off until you turn it on), and showInChat shows you as your player on the messages you write in our Discord chat channel (on until you turn it off; a private profile never shows). Hiding the GitHub account also hides the Contributor badge on the profile. Send at least one field. 404 when that account is not linked.",
			errors: [{ code: "NOT_LINKED", status: 404 }],
			response: z.object({
				contributorTitle: z.enum(CONTRIBUTOR_TITLE_MODES).optional(),
				messageMe: z.boolean().optional(),
				showInChat: z.boolean().optional(),
				showOnProfile: z.boolean(),
			}),
			summary: "Change how a linked account shows",
			tags: ["core"],
		}),
		requireUser,
		connectionsLimit,
		validate("param", connectionParam),
		validate(
			"json",
			z
				.object({
					contributorTitle: z.enum(CONTRIBUTOR_TITLE_MODES).optional(),
					messageMe: z.boolean().optional(),
					showInChat: z.boolean().optional(),
					showOnProfile: z.boolean().optional(),
				})
				.strict()
		),
		async (c) => {
			const user = currentUser(c);
			const { provider } = c.req.valid("param");
			const { contributorTitle, messageMe, showInChat, showOnProfile } =
				c.req.valid("json");
			if (
				contributorTitle === undefined &&
				messageMe === undefined &&
				showInChat === undefined &&
				showOnProfile === undefined
			) {
				throw badRequest("Nothing to change");
			}
			if (contributorTitle !== undefined && provider !== "github") {
				throw badRequest("Only a GitHub link has a Contributor title");
			}
			if (messageMe !== undefined && provider !== "discord") {
				throw badRequest("Only a Discord link has a message setting");
			}
			if (showInChat !== undefined && provider !== "discord") {
				throw badRequest("Only a Discord link has a chat setting");
			}
			const row = await AccountModel.findOneAndUpdate(
				{ providerId: provider, userId: user.id },
				{
					$set: {
						...(contributorTitle === undefined ? {} : { contributorTitle }),
						...(messageMe === undefined ? {} : { messageMe }),
						...(showInChat === undefined ? {} : { showInChat }),
						...(showOnProfile === undefined ? {} : { showOnProfile }),
					},
				},
				{ returnDocument: "after" }
			)
				.select({
					accountId: 1,
					contributorTitle: 1,
					messageMe: 1,
					shareRank: 1,
					showInChat: 1,
					showOnProfile: 1,
				})
				.lean();
			if (!row) {
				throw new HttpError(404, "NOT_LINKED", "This account is not linked");
			}
			if (provider === "github") {
				await refreshContributor(user);
			}
			if (messageMe === false) {
				await dropUnaskedRelays(row.accountId);
			}
			return c.json({
				...(provider === "github"
					? { contributorTitle: contributorTitleMode(row.contributorTitle) }
					: {
							messageMe: row.messageMe === true,
							showInChat: showsInChat(row),
						}),
				showOnProfile:
					row.showOnProfile ?? LINKED_ACCOUNT_SHOWN_BY_DEFAULT[provider],
			});
		}
	)
	/**
	 * DELETE /api/core/settings/connections/:provider → unlink Discord or
	 * GitHub. Steam is the account and can never be unlinked (400). Unlinking
	 * GitHub removes the Contributor badge and its icon in game at once.
	 */
	.delete(
		"/connections/:provider",
		describe({
			description:
				"Unlink a Discord or GitHub account. Steam can never be unlinked. Unlinking GitHub removes the Contributor badge. Unlinking what is not linked changes nothing.",
			response: z.object({ removed: z.boolean() }),
			summary: "Unlink an account",
			tags: ["core"],
		}),
		requireUser,
		connectionsLimit,
		validate("param", connectionParam),
		async (c) => {
			const user = currentUser(c);
			const { provider } = c.req.valid("param");
			const result = await AccountModel.findOneAndDelete({
				providerId: provider,
				userId: user.id,
			})
				.select({ accountId: 1 })
				.lean();
			if (provider === "github" && result) {
				await refreshContributor(user);
				// The Contributor title (#945) goes with the link.
				syncRoleTitlesSoon(user.id);
			}
			// The bot takes the Titan+ role and the others back on its next round.
			if (provider === "discord" && result?.accountId) {
				await dropDiscordRelays([result.accountId]);
				await checkRolesOfDiscord(result.accountId);
			}
			return c.json({ removed: result !== null });
		}
	);
