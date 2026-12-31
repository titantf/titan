import type { Look } from "@/lib/accent";
import { EARLY_LITE_SCRIPT } from "@/lib/early-lite";

/**
 * Low performance mode's "Auto" for a weak device, while the page loads. Not
 * for a pick of On or Off, nor for a device that was found before.
 */
export function EarlyLiteScript({
	look: { lite, liteAuto },
	nonce,
}: {
	look: Look;
	nonce?: string;
}) {
	if (lite !== "auto" || liteAuto) {
		return null;
	}
	return (
		<script
			// biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed script of this repo, no user data.
			dangerouslySetInnerHTML={{ __html: EARLY_LITE_SCRIPT }}
			nonce={nonce}
		/>
	);
}
