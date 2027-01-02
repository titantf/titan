import {
	COUNTER_DOMAIN,
	COUNTER_SRC,
	VISIT_COUNTER_SCRIPT,
} from "@/lib/visit-counter";

/**
 * Counts the visit: a member's at once, anyone else's when lib/visit-counter.ts
 * says so (#7045). Plain tags, not next/script: the server writes them, so no
 * client code ships for them in the shell.
 */
export function VisitCounterScript({
	nonce,
	signedIn,
}: {
	nonce?: string;
	signedIn: boolean;
}) {
	if (signedIn) {
		return (
			<script
				async
				data-domain={COUNTER_DOMAIN}
				nonce={nonce}
				src={COUNTER_SRC}
			/>
		);
	}
	return (
		<script
			// biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed script of this repo, no user data.
			dangerouslySetInnerHTML={{ __html: VISIT_COUNTER_SCRIPT }}
			nonce={nonce}
		/>
	);
}
