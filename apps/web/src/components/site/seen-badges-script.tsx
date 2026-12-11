import { SEEN_BADGES_SCRIPT } from "@/lib/new-badges/prepaint";

/**
 * For <head>: hides the "New" badges this browser has already opened before
 * the first paint (lib/new-badges/prepaint.ts). A server component: the
 * script is in the HTML and no client code ships for it.
 */
export function SeenBadgesScript({ nonce }: { nonce?: string }) {
	return (
		<script
			// biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed script of this repo, no user data.
			dangerouslySetInnerHTML={{ __html: SEEN_BADGES_SCRIPT }}
			nonce={nonce}
		/>
	);
}
