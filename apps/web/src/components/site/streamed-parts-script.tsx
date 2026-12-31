import { STREAMED_PARTS_SCRIPT } from "@/lib/streamed-parts";

/** Shows each streamed part of the page as soon as it is there (#1459). */
export function StreamedPartsScript({ nonce }: { nonce?: string }) {
	return (
		<script
			// biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed script of this repo, no user data.
			dangerouslySetInnerHTML={{ __html: STREAMED_PARTS_SCRIPT }}
			nonce={nonce}
		/>
	);
}
