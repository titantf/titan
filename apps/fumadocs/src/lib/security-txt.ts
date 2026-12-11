/** RFC 9116 location of the disclosure policy. */
export const SECURITY_TXT_PATH = "/.well-known/security.txt";

/**
 * Where to report a vulnerability, from the repository's SECURITY.md: privately
 * to a titantf organization owner, on GitHub or on the titan.tf Discord. The
 * Discord invite is the public way in, so it is the `Contact:` line.
 */
export const SECURITY_CONTACT = "https://titan.tf/discord";

const EXPIRY_DAYS = 365;
const DAY_MS = 86_400_000;

/**
 * The security.txt file (RFC 9116). `Expires` is a year after `now`, so a file
 * served per request never goes stale.
 */
export function securityTxt({
	canonicalUrl,
	now,
}: {
	canonicalUrl: string;
	now: Date;
}): string {
	const expires = new Date(now.getTime() + EXPIRY_DAYS * DAY_MS);
	return [
		`Contact: ${SECURITY_CONTACT}`,
		`Expires: ${expires.toISOString()}`,
		"Preferred-Languages: en",
		`Canonical: ${canonicalUrl}`,
		"",
	].join("\n");
}
