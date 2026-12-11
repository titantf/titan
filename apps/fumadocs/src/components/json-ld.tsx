import type { JsonLdData } from "@/lib/json-ld";

const LESS_THAN = /</gu;

/**
 * Structured data for search engines. `<` is escaped so page text cannot
 * close the script tag.
 */
export function JsonLd({ data }: { data: JsonLdData }) {
	const html = JSON.stringify(data).replace(LESS_THAN, "\\u003c");

	return (
		<script
			// biome-ignore lint/security/noDangerouslySetInnerHtml: server-built JSON-LD, escaped above
			dangerouslySetInnerHTML={{ __html: html }}
			type="application/ld+json"
		/>
	);
}
