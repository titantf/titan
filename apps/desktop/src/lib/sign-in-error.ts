/** What a sign-in that didn't work says, by its `auth://error` code. */
const TEXT = new Map([
	["access_denied", "Sign-in was cancelled."],
	[
		"account_moved",
		"This account was moved to another Steam account. Sign in with that one.",
	],
	[
		"banned_user",
		"This account is banned. Your browser shows the ban and how to appeal it.",
	],
	["expired", "Sign-in timed out. Try again."],
	[
		"keyring",
		"This computer couldn't save your sign-in. Restart the launcher and sign in again.",
	],
	[
		"unreachable",
		"Couldn't finish signing in because titan.tf can't be reached. Check your internet and sign in again.",
	],
	[
		"unreadable",
		"Your saved sign-in couldn't be read. Restart the launcher to try again, or sign in again.",
	],
]);

export const signInErrorText = (code: string): string =>
	TEXT.get(code) ?? "Sign-in didn't work. Try again.";
