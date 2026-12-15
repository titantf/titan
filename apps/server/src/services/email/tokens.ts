// Signed values for player email: the one-click unsubscribe token (a link in
// every optional mail, no sign-in needed) and the hash of a verification
// code. Both are HMAC-SHA256 under the auth secret with their own label, so a
// value of one kind never passes as the other.
import { createHmac, timingSafeEqual } from "node:crypto";

import { EMAIL_CATEGORIES, type EmailCategory } from "./types";

const UNSUBSCRIBE_LABEL = "titan-email-unsubscribe:v1";
const CODE_LABEL = "titan-email-code:v1";
const USER_ID = /^[a-f0-9]{24}$/;

const mac = (secret: string, label: string, value: string) =>
	createHmac("sha256", secret).update(`${label}\n${value}`).digest("base64url");

const sameText = (a: string, b: string) => {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
};

/** `<userId>.<category>.<mac>`: stops `category` mail for that player. */
export function unsubscribeToken(
	secret: string,
	userId: string,
	category: EmailCategory
): string {
	return `${userId}.${category}.${mac(secret, UNSUBSCRIBE_LABEL, `${userId}.${category}`)}`;
}

export function readUnsubscribeToken(
	secret: string,
	token: string
): { category: EmailCategory; userId: string } | null {
	const [userId, category, signature, ...rest] = token.split(".");
	if (
		rest.length > 0 ||
		!(userId && category && signature) ||
		!USER_ID.test(userId) ||
		!(EMAIL_CATEGORIES as readonly string[]).includes(category)
	) {
		return null;
	}
	const expected = mac(secret, UNSUBSCRIBE_LABEL, `${userId}.${category}`);
	return sameText(signature, expected)
		? { category: category as EmailCategory, userId }
		: null;
}

/** Hash of a verification code, bound to the player and the address. */
export const codeHash = (
	secret: string,
	userId: string,
	address: string,
	code: string
): string => mac(secret, CODE_LABEL, `${userId}\n${address}\n${code}`);

export const codeMatches = (stored: string, candidate: string): boolean =>
	sameText(stored, candidate);
