import type { Metadata } from "next";

import { DocsArticle, docsMetadata } from "@/components/docs/docs-article";
import { docsSource } from "@/lib/docs/source";

/** Every page of the docs below the home: `/docs/casino/jackpot`. */
export default async function DocsPage(props: PageProps<"/docs/[...slug]">) {
	const { slug } = await props.params;
	return <DocsArticle slug={slug} />;
}

/** All pages are known at build time; the home has its own route. */
export function generateStaticParams() {
	return docsSource.generateParams().filter((params) => params.slug.length > 0);
}

export async function generateMetadata(
	props: PageProps<"/docs/[...slug]">
): Promise<Metadata> {
	const { slug } = await props.params;
	return docsMetadata(slug);
}
