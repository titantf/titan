import type { Account } from "./types";

/** The account's role, also while staff tools wait for the second step (#484). */
export const accountRole = (me: Account): string =>
	me.twoStep?.role ?? me.user.role;
