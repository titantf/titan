// The linked accounts a profile shows (GitHub login, Discord username) and the
// Contributor badge. Public: only handles the owner chose to show, never an
// account id or a token. The badge and the counted contributor level (#676)
// name the GitHub work, so they show only while the GitHub link is shown. A
// contributor level staff set by hand (#1431) says nothing of GitHub, so it
// shows without a link too.
import {
	type ContributorLevel,
	contributorLevelFor,
	raiseContributorLevel,
} from "@hype/contracts/contributor-levels";
import {
	type ContributorRepo,
	contributorTitleMode,
	LINKED_ACCOUNT_SHOWN_BY_DEFAULT,
} from "@hype/contracts/linked-accounts";
import { AccountModel, type mongoose } from "@hype/db";

import { handSetLevelOf } from "../titles/role-level-rows";

export interface ProfileLinks {
	/** Shown only when the owner turned it on (off by default). */
	discord: { username: string } | null;
	/** Shown unless the owner turned it off. */
	github: { login: string; url: string } | null;
}

export interface ProfileLinksView {
	/**
	 * Wears the title (services/github) and has commits in a public titantf
	 * repository (`repos`, the badge) or a contributor level (`level`, #676):
	 * from merged pull requests and completed issues, counted only while the
	 * GitHub link is shown, or the least level staff set by hand (#1431).
	 */
	contributor: {
		level: ContributorLevel | null;
		repos: ContributorRepo[];
	} | null;
	links: ProfileLinks;
}

const GITHUB_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export async function profileLinksOf(
	userId: mongoose.Types.ObjectId
): Promise<ProfileLinksView> {
	const [rows, byHand] = await Promise.all([
		AccountModel.find({
			providerId: { $in: ["discord", "github"] },
			userId,
		})
			.select({
				contributions: 1,
				contributorTitle: 1,
				githubCompletedIssues: 1,
				githubMergedPrs: 1,
				providerId: 1,
				showOnProfile: 1,
				username: 1,
			})
			.lean(),
		handSetLevelOf("contributor", userId),
	]);
	const discord = rows.find((r) => r.providerId === "discord");
	const github = rows.find((r) => r.providerId === "github");
	const shown = (
		row: (typeof rows)[number] | undefined,
		provider: "discord" | "github"
	) =>
		Boolean(
			row?.username &&
				(row.showOnProfile ?? LINKED_ACCOUNT_SHOWN_BY_DEFAULT[provider])
		);
	// "Don't wear it" (Settings > Connections) takes the chip off the profile.
	const wears = contributorTitleMode(github?.contributorTitle) !== "off";
	const login = github?.username ?? "";
	const work = shown(github, "github") ? github : undefined;
	const repos = (work?.contributions ?? []).map((r) => ({
		commits: r.commits,
		repo: r.repo,
	}));
	const level = raiseContributorLevel(
		contributorLevelFor({
			completedIssues: work?.githubCompletedIssues ?? 0,
			mergedPrs: work?.githubMergedPrs ?? 0,
		}),
		byHand
	);
	return {
		contributor: (repos.length > 0 || level) && wears ? { level, repos } : null,
		links: {
			discord:
				discord?.username && shown(discord, "discord")
					? { username: discord.username }
					: null,
			github:
				shown(github, "github") && GITHUB_LOGIN_RE.test(login)
					? { login, url: `https://github.com/${login}` }
					: null,
		},
	};
}
