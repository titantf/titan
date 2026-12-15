import type { Metadata } from "next";

import { DocsArticle, docsMetadata } from "@/components/docs/docs-article";

/** The docs home (`content/docs/index.mdx` of the docs). */
export default function DocsHome() {
	return <DocsArticle />;
}

export function generateMetadata(): Metadata {
	return docsMetadata();
}
