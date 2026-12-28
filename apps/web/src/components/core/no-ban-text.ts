/**
 * What the ban page says when it has no ban to show. Only a viewer the site
 * knows can read that there is none: anybody else has to sign in first.
 */
export function noBanText({
	expired,
	known,
	otherPlayer,
}: {
	/** The link of a refused sign-in, over an hour old. */
	expired: boolean;
	/** The viewer is signed in, or came with a link that still works. */
	known: boolean;
	/** The page is about somebody else's account. */
	otherPlayer: boolean;
}): { description: string; title: string } {
	if (otherPlayer) {
		return {
			description: "This account has no active ban.",
			title: "No active ban",
		};
	}
	if (known) {
		return {
			description: "Your account has no active ban.",
			title: "No active ban",
		};
	}
	if (expired) {
		return {
			description:
				"The link from a refused sign-in works for one hour. Sign in with Steam again to see your ban, your appeal and what staff answered.",
			title: "This link expired",
		};
	}
	return {
		description:
			"Sign in with Steam to see if your account is banned. If it is, you can read the reason, when it ends and what staff answered, and appeal.",
		title: "Were you banned?",
	};
}
