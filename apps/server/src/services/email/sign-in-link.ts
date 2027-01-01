// Sign in with a one-time link sent by email (#208): the API server's half of
// the Better Auth `emailLink` plugin (packages/auth/src/plugins/email-link.ts).
// The plugin owns the token and the session; this finds the account of a
// confirmed contact address and puts the link in the email outbox. Loaded
// lazily by services.ts (the outbox imports lib/http, which imports auth).
import { createHash } from "node:crypto";

import { safeReturnPage } from "@hype/contracts/return-page";
import { EmailAddressModel, type mongoose } from "@hype/db";
import { mirrorSteamBan } from "@hype/db/lib/bans";

import { deliveryAddress, enqueueEmail, normalizeAddress } from "./outbox";

/** More accounts than this that once had one address are not looked at. */
const SAME_ADDRESS_MAX = 20;

/**
 * The id of the one account whose confirmed contact email is `email`, else
 * null. An address confirmed on two accounts signs in to neither: the player
 * uses Steam and picks the account there. An account that has another contact
 * email by now keeps its row of the old one; it does not count (#6675).
 */
export async function findSignInAccount(email: string): Promise<string | null> {
	const address = normalizeAddress(email);
	const rows = await EmailAddressModel.find({
		address,
		verifiedAt: { $ne: null },
	})
		.select({ userId: 1 })
		.limit(SAME_ADDRESS_MAX + 1)
		.lean<{ userId: mongoose.Types.ObjectId }[]>();
	if (rows.length > SAME_ADDRESS_MAX) {
		return null;
	}
	const users = await Promise.all(
		rows.map(async (row) => {
			const userId = String(row.userId);
			// Still the contact email in Settings (editing it unconfirms the address).
			const target = await deliveryAddress(userId);
			return target.ok && target.address === address ? userId : null;
		})
	);
	const [userId, another] = users.filter((id) => id !== null);
	return userId && !another ? userId : null;
}

/**
 * Queue the sign-in link email to the account's confirmed address. The link
 * goes back to `callbackURL` when that is a page of this site.
 */
export async function sendSignInLink({
	callbackURL,
	expiresInMinutes,
	token,
	userId,
}: {
	callbackURL?: string | undefined;
	expiresInMinutes: number;
	token: string;
	userId: string;
}): Promise<void> {
	const tokenId = createHash("sha256")
		.update(token)
		.digest("base64url")
		.slice(0, 16);
	const returnTo = safeReturnPage(callbackURL);
	await enqueueEmail({
		data: { expiresInMinutes, token, ...(returnTo ? { returnTo } : {}) },
		idempotencyKey: `sign-in-link:${userId}:${tokenId}`,
		kind: "sign-in-link",
		userId,
	});
}

/** Copy an active Steam ban onto the user before the session, as Steam sign-in does. */
export async function beforeSignInLink(user: {
	id: string;
	steamId?: string | null;
}): Promise<void> {
	if (user.steamId) {
		await mirrorSteamBan(user.id, user.steamId);
	}
}
