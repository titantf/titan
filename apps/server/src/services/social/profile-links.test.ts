// What a public profile shows of linked accounts: the GitHub login unless the
// owner hides it, the Discord username only when the owner shows it, the
// Contributor badge (hidden with the GitHub link or by "Don't wear it"), and
// never an account id.
//   cd apps/server && bun test src/services/social/profile-links.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	AccountModel,
	mongoose,
	ProfileModel,
	RoleLevelModel,
	UserModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import { getProfileView, type ProfileView } from "./profiles";

let seq = 0;
async function makeUser(name: string, extra: Record<string, unknown> = {}) {
	seq += 1;
	const steamId = `7656119${String(8_200_000_000 + seq).padStart(10, "0")}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name,
		steamId,
	});
	await ProfileModel.collection.insertOne({
		activityStreak: 0,
		joinedAt: new Date(),
		name,
		steamId,
		userId: user._id,
		...extra,
	});
	const id = String(user._id);
	return {
		_id: new mongoose.Types.ObjectId(id),
		id,
		name,
		role: "user",
		steamId,
	};
}

async function link(
	userId: mongoose.Types.ObjectId,
	providerId: "discord" | "github",
	fields: Record<string, unknown>
) {
	const now = new Date();
	await AccountModel.collection.insertOne({
		accountId: `${providerId}-${String(userId)}`,
		createdAt: now,
		providerId,
		updatedAt: now,
		userId,
		...fields,
	});
}

const setShown = (
	userId: mongoose.Types.ObjectId,
	providerId: string,
	showOnProfile: boolean
) =>
	AccountModel.updateOne({ providerId, userId }, { $set: { showOnProfile } });

const publicView = async (steamId: string) =>
	(await getProfileView(steamId, null)) as ProfileView;

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	if (mongoose.connection.name === testDatabaseName(SERVER_TEST_SCOPE)) {
		await clearTestDatabase();
	}
	await mongoose.disconnect();
});

describe("linked accounts on a public profile", () => {
	test("GitHub shows by default, Discord only once the owner turns it on", async () => {
		const owner = await makeUser("Linked");
		await link(owner._id, "github", {
			contributions: [
				{ commits: 9, repo: "titantf/hype" },
				{ commits: 1, repo: "titantf/docs" },
			],
			username: "octo-cat",
		});
		await link(owner._id, "discord", { username: "octo.discord" });

		let view = await publicView(owner.steamId);
		expect(view.links).toEqual({
			discord: null,
			github: { login: "octo-cat", url: "https://github.com/octo-cat" },
		});
		expect(view.contributor).toEqual({
			level: null,
			repos: [
				{ commits: 9, repo: "titantf/hype" },
				{ commits: 1, repo: "titantf/docs" },
			],
		});

		await setShown(owner._id, "discord", true);
		await setShown(owner._id, "github", false);
		view = await publicView(owner.steamId);
		expect(view.links).toEqual({
			discord: { username: "octo.discord" },
			github: null,
		});
		// The badge names the GitHub work: it goes when GitHub is hidden.
		expect(view.contributor).toBeNull();
		expect(JSON.stringify(view)).not.toContain("titantf/hype");
		await setShown(owner._id, "github", true);
		expect((await publicView(owner.steamId)).contributor?.repos).toHaveLength(
			2
		);

		// No account id or provider internals anywhere in the public answer.
		const json = JSON.stringify(view);
		expect(json).not.toContain(`github-${owner.id}`);
		expect(json).not.toContain(`discord-${owner.id}`);
		expect(json).not.toContain("accountId");
	});

	test('"Don\'t wear it" takes the badge off the profile and keeps the login', async () => {
		const owner = await makeUser("Modest");
		await link(owner._id, "github", {
			contributions: [{ commits: 3, repo: "titantf/hype" }],
			contributorTitle: "off",
			username: "modest-cat",
		});
		let view = await publicView(owner.steamId);
		expect(view.contributor).toBeNull();
		expect(view.links.github?.login).toBe("modest-cat");

		await AccountModel.updateOne(
			{ providerId: "github", userId: owner._id },
			{ $set: { contributorTitle: "always" } }
		);
		view = await publicView(owner.steamId);
		expect(view.contributor?.repos).toEqual([
			{ commits: 3, repo: "titantf/hype" },
		]);
	});

	test("the contributor level (#676) shows with the GitHub link, also without commits", async () => {
		const owner = await makeUser("Reporter");
		await link(owner._id, "github", {
			githubCompletedIssues: 3,
			githubMergedPrs: 4,
			username: "issue-cat",
		});
		let view = await publicView(owner.steamId);
		expect(view.contributor).toEqual({
			level: {
				completedIssues: 3,
				level: 3,
				mergedPrs: 4,
				name: "Builder",
				next: { name: "Engineer", points: 40 },
				points: 15,
			},
			repos: [],
		});
		await setShown(owner._id, "github", false);
		view = await publicView(owner.steamId);
		expect(view.contributor).toBeNull();
	});

	test("a contributor level staff set shows without GitHub, and never its work", async () => {
		const owner = await makeUser("Mapper");
		await RoleLevelModel.create({
			level: 2,
			reason: "Map work",
			role: "contributor",
			setAt: new Date(),
			setBy: owner._id,
			userId: owner._id,
		});
		const byHand = {
			level: {
				completedIssues: 0,
				level: 2,
				mergedPrs: 0,
				name: "Tinkerer" as const,
				next: { name: "Builder" as const, points: 15 },
				points: 0,
			},
			repos: [],
		};
		let view = await publicView(owner.steamId);
		expect(view.contributor).toEqual(byHand);
		await link(owner._id, "github", {
			contributions: [{ commits: 9, repo: "titantf/hype" }],
			githubMergedPrs: 20,
			username: "map-cat",
		});
		view = await publicView(owner.steamId);
		expect(view.contributor?.level?.level).toBe(4);
		await setShown(owner._id, "github", false);
		view = await publicView(owner.steamId);
		expect(view.contributor).toEqual(byHand);
	});

	test("nothing linked: no chips and no badge", async () => {
		const owner = await makeUser("Plain");
		const view = await publicView(owner.steamId);
		expect(view.links).toEqual({ discord: null, github: null });
		expect(view.contributor).toBeNull();
	});

	test("a Discord link without a stored username shows nothing even when on", async () => {
		const owner = await makeUser("OldDiscord");
		await link(owner._id, "discord", { showOnProfile: true });
		const view = await publicView(owner.steamId);
		expect(view.links.discord).toBeNull();
	});

	test("a private profile shows strangers no links or badge", async () => {
		const owner = await makeUser("Hidden", {
			settings: { privateProfile: true },
		});
		await link(owner._id, "github", {
			contributions: [{ commits: 3, repo: "titantf/hype" }],
			username: "hidden-octo",
		});
		const view = await getProfileView(owner.steamId, null);
		expect(JSON.stringify(view)).not.toContain("hidden-octo");
		expect("links" in view).toBe(false);
		expect("contributor" in view).toBe(false);
	});
});
