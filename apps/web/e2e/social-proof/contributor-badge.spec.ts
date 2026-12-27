// The Contributor badge (#489) on a desktop and a phone: a player with commits
// shows GitHub and the badge on their profile, hides GitHub (the badge and the
// commits go with it, in the API too), and picks "Don't wear it" (the login
// stays, the badge goes). Another player looks at the profile each time.
import { type Browser, expect, test } from "@playwright/test";

import { ROLE_USERS } from "../env";
import { me } from "../flows/helpers";
import { inDatabase } from "../two-step/kit";
import {
	onlyLocal,
	openScreen,
	pressToOpen,
	SLOW,
	SOON,
	WIDTHS,
	type Width,
} from "./kit";

const COMMITS = 12;
const LOGIN = "demo-contributor";
const SETTINGS = "/api/core/settings/connections";

/** The demo site has no GitHub sign-in: the link as the sync leaves it. */
const LINK_GITHUB = `
	const now = new Date();
	await db.AccountModel.collection.updateOne(
		{ providerId: "github", userId: user._id },
		{
			$set: {
				accountId: "e2e-contributor",
				contributions: [
					{ commits: Number(process.env.COMMITS), repo: "titantf/titan" },
				],
				contributionsSyncedAt: now,
				contributorTitle: "auto",
				githubMergedPrs: 2,
				showOnProfile: true,
				updatedAt: now,
				username: process.env.LOGIN,
			},
			$setOnInsert: { createdAt: now },
		},
		{ upsert: true }
	);
`;
const UNLINK_GITHUB = `
	await db.AccountModel.collection.deleteOne({
		accountId: "e2e-contributor",
		userId: user._id,
	});
`;

interface Look {
	badge: boolean;
	github: boolean;
	/** The picture's name. */
	shot: string;
	steamId: string;
	width: Width;
}

/**
 * What another player gets of the profile, from the API and on the page. A new
 * browser each time: the medals are public and a browser keeps them 2 minutes.
 */
async function lookAtProfile(
	browser: Browser,
	{ badge, github, shot, steamId, width }: Look
): Promise<void> {
	const visitor = await openScreen(browser, "user2", width);
	const { api, page } = visitor;
	const profile = await api.get<{
		contributor: { repos: { commits: number; repo: string }[] } | null;
		links: { github: { login: string } | null };
	}>(`/api/social/profiles/${steamId}`);
	expect(profile.status).toBe(200);
	expect(profile.body.links.github?.login).toBe(github ? LOGIN : undefined);
	expect(profile.body.contributor?.repos).toEqual(
		badge ? [{ commits: COMMITS, repo: "titantf/titan" }] : undefined
	);
	const medals = await api.get<{ progress: { commits: number } }>(
		`/api/medals/players/${steamId}`
	);
	expect(medals.status).toBe(200);
	expect(medals.body.progress.commits).toBe(github ? COMMITS : 0);

	await page.goto(`/u/${steamId}`);
	const name = page.locator('[data-slot="profile-details"] h1');
	await expect(name).toBeVisible(SLOW);
	const link = page.locator('[data-profile-link="github"]');
	const mark = name.locator('[data-role-mark="contributor"]');
	await expect(link).toHaveCount(github ? 1 : 0, SLOW);
	await expect(mark).toHaveCount(badge ? 1 : 0, SLOW);
	await name.scrollIntoViewIfNeeded();
	await visitor.shoot(shot);
	await visitor.context.close();
}

test("the Contributor badge follows the GitHub link and the title choice (#489)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	const KEY = ROLE_USERS.user;
	try {
		for (const width of WIDTHS) {
			await test.step(width, async () => {
				inDatabase("link GitHub", LINK_GITHUB, {
					COMMITS: String(COMMITS),
					KEY,
					LOGIN,
				});
				const owner = await openScreen(browser, "user", width);
				const { steamId } = (await me(owner.api)).profile;
				const { page } = owner;
				const saved = async () => {
					const { body } = await owner.api.get<{
						github: { contributorTitle: string; showOnProfile: boolean };
					}>(SETTINGS);
					return `${body.github.showOnProfile} ${body.github.contributorTitle}`;
				};

				// 1. Shown: the login, the badge and the title choice.
				await page.goto("/settings/connections");
				const title = page.getByRole("combobox", { name: "Contributor title" });
				await expect(title).toBeVisible(SLOW);
				// The list of accounts can draw again while it loads.
				await expect(() => title.scrollIntoViewIfNeeded(SOON)).toPass(SLOW);
				await owner.shoot("contributor-settings-shown");
				await lookAtProfile(browser, {
					badge: true,
					github: true,
					shot: "contributor-profile-shown",
					steamId,
					width,
				});

				// 2. GitHub hidden: its row is the last with the switch.
				const show = page
					.getByRole("switch", { name: "Show on profile" })
					.last();
				await owner.press(show);
				await expect.poll(saved, SLOW).toBe("false auto");
				await expect(show).not.toBeChecked();
				await owner.shoot("contributor-settings-hidden");
				await lookAtProfile(browser, {
					badge: false,
					github: false,
					shot: "contributor-profile-hidden",
					steamId,
					width,
				});

				// 3. Shown again, but the title is not worn.
				await owner.press(show);
				await expect.poll(saved, SLOW).toBe("true auto");
				const off = page.getByRole("option", {
					exact: true,
					name: "Don't wear it",
				});
				await pressToOpen(owner, title, off);
				await owner.shoot("contributor-title-choices");
				await owner.press(off);
				await expect.poll(saved, SLOW).toBe("true off");
				await expect(title).toContainText("Don't wear it");
				await owner.shoot("contributor-settings-not-worn");
				await lookAtProfile(browser, {
					badge: false,
					github: true,
					shot: "contributor-profile-not-worn",
					steamId,
					width,
				});

				await owner.context.close();
			});
		}
	} finally {
		inDatabase("unlink GitHub", UNLINK_GITHUB, { KEY });
	}
});
