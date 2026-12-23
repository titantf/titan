// Better Auth collections (owned by Better Auth's mongodb adapter — these
// mongoose models are for READING / joining only; never create users or
// sessions through them).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Roles stored on `user.role` (Better Auth admin plugin). */
export const USER_ROLES = ["user", "mod", "admin", "root"] as const;
export type UserRole = (typeof USER_ROLES)[number];

const userSchema = new Schema(
	{
		_id: { auto: true, type: ObjectId },
		/** When the player confirmed 18 or older (contracts/age.ts). */
		adultConfirmedAt: { type: Date },
		/**
		 * `under16 | 16plus | under18 | 18plus`, or `minor` (under 18, said in game
		 * before the 16+ question); unset until the first answer. Unset it to let
		 * the player answer again.
		 */
		ageBracket: { type: String },
		/** When the player confirmed 16 or older. */
		ageConfirmedAt: { type: Date },
		/** When the player said they are under 16 (a flag for staff; nothing is deleted). */
		ageRestrictedAt: { type: Date },
		banExpires: { type: Date },
		banned: { default: false, type: Boolean },
		banReason: { type: String },
		createdAt: { default: Date.now, required: true, type: Date },
		email: { required: true, type: String, unique: true },
		emailVerified: { default: false, required: true, type: Boolean },
		image: { type: String },
		name: { required: true, type: String },
		role: { default: "user", type: String },
		/**
		 * Staff flag (#753): the account is left out of the season standings,
		 * season rank badges and the top 100 payout (staff automation accounts).
		 * Its season XP and level stay. Set from the admin user page.
		 */
		seasonExcluded: { default: false, type: Boolean },
		/** The staff reason given with the last change of `seasonExcluded`. */
		seasonExcludedReason: { type: String },
		steamId: { type: String },
		/**
		 * First Titan 3 activity (ours, not Better Auth's): the earliest
		 * sign-in on the site or launcher, or game on a Titan server, since the
		 * launch. Unset until there is one (lib/member-numbers.ts).
		 */
		titan3FirstSeenAt: { type: Date },
		/**
		 * Titan 3 number: the order of `titan3FirstSeenAt`, from 1. Set once
		 * by lib/member-numbers.ts, never changed or reused.
		 */
		titan3Number: { type: Number },
		updatedAt: { default: Date.now, required: true, type: Date },
	},
	{ collection: "user" }
);
userSchema.index(
	{ steamId: 1 },
	{ partialFilterExpression: { steamId: { $gt: "" } }, unique: true }
);
// Admin console filters / dashboard counters (staff list, banned list).
userSchema.index({ role: 1 });
userSchema.index({ banned: 1 }, { partialFilterExpression: { banned: true } });
// The few accounts left out of the season boards (seasons/excluded.ts).
userSchema.index(
	{ seasonExcluded: 1 },
	{ partialFilterExpression: { seasonExcluded: true } }
);
// One player per Titan 3 number (lib/member-numbers.ts).
userSchema.index(
	{ titan3Number: 1 },
	{
		partialFilterExpression: { titan3Number: { $type: "number" } },
		unique: true,
	}
);

const sessionSchema = new Schema(
	{
		_id: { auto: true, type: ObjectId },
		createdAt: { default: Date.now, required: true, type: Date },
		expiresAt: { required: true, type: Date },
		impersonatedBy: { type: String },
		ipAddress: { type: String },
		token: { required: true, type: String, unique: true },
		updatedAt: { default: Date.now, required: true, type: Date },
		userAgent: { type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "session" }
);
sessionSchema.index({ userId: 1 });
// Better Auth deletes sessions only on sign-out or when an expired token is
// presented; purge the rest when they expire.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const accountSchema = new Schema(
	{
		_id: { auto: true, type: ObjectId },
		accessToken: { type: String },
		accessTokenExpiresAt: { type: Date },
		accountId: { required: true, type: String },
		createdAt: { default: Date.now, required: true, type: Date },
		idToken: { type: String },
		password: { type: String },
		providerId: { required: true, type: String },
		refreshToken: { type: String },
		refreshTokenExpiresAt: { type: Date },
		scope: { type: String },
		/**
		 * Ours, not Better Auth's, and only on Discord rows: the owner lets the
		 * Discord bot show their Steam name, SteamID and stats to other members
		 * (`/sharing`, apps/server/src/services/discord-bot/data.ts). Absent =
		 * off, so every link starts private. It lives on the link row on
		 * purpose: removing the link removes the consent with it.
		 */
		shareRank: { type: Boolean },
		/**
		 * Discord and GitHub rows: show this link on the public profile. Absent
		 * = the provider's default (GitHub shown, Discord hidden, see
		 * @hype/contracts/linked-accounts). Removed with the link.
		 */
		showOnProfile: { type: Boolean },
		/**
		 * GitHub rows only: where a Contributor wears the title ("auto",
		 * "always", "off"; @hype/contracts/linked-accounts). Absent = "auto".
		 */
		contributorTitle: { type: String },
		/**
		 * GitHub rows only (apps/server/src/services/github): the player's
		 * commits per public repository of the titan GitHub organisation, from
		 * the last sync. At least one = Contributor. Removed with the link.
		 */
		contributions: {
			default: undefined,
			type: [
				{
					_id: false,
					commits: { min: 1, required: true, type: Number },
					repo: { required: true, type: String },
				},
			],
		},
		/**
		 * GitHub rows only: a merge reported by the GitHub webhook put a row in
		 * `contributions` that GitHub's own lists may not show yet. Until this
		 * time the sync adds to the rows instead of replacing them.
		 */
		contributionsHeldUntil: { type: Date },
		contributionsSyncedAt: { type: Date },
		/**
		 * GitHub rows only (#676, apps/server/src/services/github/
		 * contributor-levels.ts): merged pull requests and issues they opened
		 * closed as completed, in the public titantf repositories, all time,
		 * from the last count. The contributor level comes from these
		 * (@hype/contracts/contributor-levels). Removed with the link.
		 */
		githubCompletedIssues: { min: 0, type: Number },
		githubCountedAt: { type: Date },
		githubMergedPrs: { min: 0, type: Number },
		updatedAt: { default: Date.now, required: true, type: Date },
		userId: { ref: "User", required: true, type: ObjectId },
		/**
		 * Public handle of a linked account (GitHub login, Discord username),
		 * written by Better Auth at link time (`getAccountFields`) and by the
		 * GitHub sync. Never the account id.
		 */
		username: { type: String },
	},
	{ collection: "account" }
);
accountSchema.index({ accountId: 1, providerId: 1 }, { unique: true });
accountSchema.index({ userId: 1 });
// The Contributor sync walks the GitHub links.
accountSchema.index({ providerId: 1, userId: 1 });

const verificationSchema = new Schema(
	{
		_id: { auto: true, type: ObjectId },
		createdAt: { default: Date.now, required: true, type: Date },
		expiresAt: { required: true, type: Date },
		identifier: { required: true, type: String },
		updatedAt: { default: Date.now, required: true, type: Date },
		value: { required: true, type: String },
	},
	{ collection: "verification" }
);
verificationSchema.index({ identifier: 1 });
verificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * Better Auth's database rate limiter (`rateLimit` collection). Its consume()
 * relies on a duplicate-key error to stop concurrent first requests from each
 * inserting a row for the same key — without this unique index every racer
 * got its own counter and the limit became max × rows.
 */
const authRateLimitSchema = new Schema(
	{
		_id: { auto: true, type: ObjectId },
		count: { required: true, type: Number },
		key: { required: true, type: String },
		lastRequest: { required: true, type: Number },
	},
	{ collection: "rateLimit", versionKey: false }
);
authRateLimitSchema.index({ key: 1 }, { unique: true });
// Better Auth prunes rows by `lastRequest < cutoff`.
authRateLimitSchema.index({ lastRequest: 1 });
/**
 * Counters are disposable: before the unique index is built, drop every key
 * that has more than one row (it simply starts a fresh window).
 */
authRateLimitSchema.static("beforeSyncIndexes", async function dedupe() {
	const duplicates = await this.aggregate<{ _id: string }>([
		{ $group: { _id: "$key", n: { $sum: 1 } } },
		{ $match: { n: { $gt: 1 } } },
		{ $project: { _id: 1 } },
	]);
	if (duplicates.length > 0) {
		await this.deleteMany({ key: { $in: duplicates.map((d) => d._id) } });
	}
});

export const UserModel = defineModel("User", userSchema);
export const SessionModel = defineModel("Session", sessionSchema);
export const AccountModel = defineModel("Account", accountSchema);
export const VerificationModel = defineModel(
	"Verification",
	verificationSchema
);
export const AuthRateLimitModel = defineModel(
	"AuthRateLimit",
	authRateLimitSchema
);
export type UserDoc = InferSchemaType<typeof userSchema>;

/** @deprecated scaffold names — use the `*Model` exports. */
export {
	AccountModel as Account,
	SessionModel as Session,
	UserModel as User,
	VerificationModel as Verification,
};
