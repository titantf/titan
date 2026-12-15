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
		/** `under16 | 16plus | under18 | 18plus`; unset until the first answer. */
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
		steamId: { type: String },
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
		updatedAt: { default: Date.now, required: true, type: Date },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "account" }
);
accountSchema.index({ accountId: 1, providerId: 1 }, { unique: true });
accountSchema.index({ userId: 1 });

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
