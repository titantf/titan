/** How long one "Agree" lasts before the posting rules are shown again. */
export const RULES_AGREEMENT_DAYS = 7;

const DAY_MS = 86_400_000;
const WHOLE_NUMBER = /^\d+$/u;

/** Posting rules of the activity feed (legacy home.php modal). */
export const POSTING_RULES = [
	{
		id: "spam",
		title: "No spamming",
		detail: "Don't post the same thing more than once a day.",
	},
	{
		id: "nsfw",
		title: "No NSFW or gore",
		detail: "Nothing sexual, gory or disturbing.",
	},
	{
		id: "ads",
		title: "No advertising",
		detail: "No trade adverts, paid services, Steam groups or Discord servers.",
	},
	{
		id: "nice",
		title: "Be nice",
		detail: "No harassment or insults, even as a joke.",
	},
] as const;

export type PostingRuleId = (typeof POSTING_RULES)[number]["id"];

/** One answer per player, so a second account on the same browser is still asked. */
export function rulesAgreementKey(userId: string): string {
	return `social.rulesAgreedAt:${userId}`;
}

/**
 * True when the player has to see the rules again. `stored` is the time of
 * the last "Agree" in milliseconds, as saved in the browser. Anything else
 * (never agreed, a damaged value, a clock set far ahead) counts as due.
 */
export function rulesAgreementDue(stored: string | null, now: number): boolean {
	if (!(stored && WHOLE_NUMBER.test(stored))) {
		return true;
	}
	const agreedAt = Number(stored);
	return Math.abs(now - agreedAt) >= RULES_AGREEMENT_DAYS * DAY_MS;
}
