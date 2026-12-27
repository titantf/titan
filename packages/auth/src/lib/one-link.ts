// A player links one Discord and one GitHub account. Better Auth allows any
// number, so the account hook (index.ts), which every way of linking passes,
// refuses a second one. Linking the same account again updates its row and
// never comes here; players who already hold two keep both until they unlink.
import type { GenericEndpointContext } from "@better-auth/core";
import { AccountModel } from "@hype/db";
import { APIError, getOAuthState } from "better-auth/api";

/** Also the `?error=` code of the link (link-errors.ts of the website). */
export const SECOND_LINK_CODE = "link_second_account";
const SECOND_LINK_MESSAGE =
	"Another account is already linked. Unlink it first, then link the new one.";

/** Throws when this player already has another account of the same provider. */
export async function refuseSecondLink(
	account: { accountId: string; providerId: string; userId: unknown },
	ctx: GenericEndpointContext | null
): Promise<void> {
	const other = await AccountModel.exists({
		accountId: { $ne: account.accountId },
		providerId: account.providerId,
		userId: String(account.userId),
	});
	if (!other) {
		return;
	}
	// A provider's callback is a page the player sees: go back to where the
	// link started, as Better Auth does for its own link errors.
	const errorURL = ctx ? (await getOAuthState())?.errorURL : undefined;
	if (ctx && errorURL) {
		const separator = errorURL.includes("?") ? "&" : "?";
		throw ctx.redirect(`${errorURL}${separator}error=${SECOND_LINK_CODE}`);
	}
	throw APIError.from("CONFLICT", {
		code: SECOND_LINK_CODE,
		message: SECOND_LINK_MESSAGE,
	});
}
