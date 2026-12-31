// The two accounts that may try auctions and live trades with each other while
// the features are off for everybody (#535). Their ids are a server setting,
// never code: MARKET_TEST_ACCOUNT_IDS, two user ids with a comma between them.
// Anything else (empty, one id, three, a typo) means nobody.
import { ENV } from "../../env.server";

type Id = string | { toString: () => string };

const USER_ID_RE = /^[a-f0-9]{24}$/;

/** `via` of the item history entry of a test: the public history leaves it out. */
export const TEST_VIA = "test";

/** The two ids of the setting, or none when it does not name exactly two. */
export function parseTestAccounts(setting: string | undefined): string[] {
	const ids = (setting ?? "").split(",").map((id) => id.trim().toLowerCase());
	const valid = ids.every((id) => USER_ID_RE.test(id));
	return valid && ids.length === 2 && ids[0] !== ids[1] ? ids : [];
}

let accounts: readonly string[] = parseTestAccounts(
	ENV.MARKET_TEST_ACCOUNT_IDS
);

/** Test-only: the setting as if the server had started with it. */
export function setTestAccountsForTests(setting: string): void {
	accounts = parseTestAccounts(setting);
}

export const isTestAccount = (userId: Id | null | undefined): boolean =>
	Boolean(userId) && accounts.includes(String(userId));

/** Both test accounts when the viewer is one of them, nobody for the rest. */
export const testersFor = (
	viewerId: Id | null | undefined
): readonly string[] => (isTestAccount(viewerId) ? accounts : []);
