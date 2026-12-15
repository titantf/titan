import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/site/page-header";
import { type DocsMenuPage, docsPlace } from "@/lib/docs/menu";
import { DOCS_ROUTE } from "@/lib/docs/shared";
import { docsSource } from "@/lib/docs/source";

import { DocsToc, DocsTocFold } from "./docs-toc";
import { docsMdxComponents } from "./mdx";

/** Sections and their parts; deeper headings stay out of "On this page". */
const TOC_DEPTH = 3;

const CRUMB =
	"rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** "Docs / Casino" over the title: the way back up from a page. */
function Crumbs({ section, url }: { section?: DocsMenuPage; url: string }) {
	if (url === DOCS_ROUTE) {
		return null;
	}
	return (
		<nav aria-label="Breadcrumb" className="pb-2.5">
			<ol className="flex flex-wrap items-center gap-x-2 font-semibold text-muted-foreground text-sm">
				<li>
					<Link className={CRUMB} href={DOCS_ROUTE}>
						Docs
					</Link>
				</li>
				{section ? (
					<>
						<li aria-hidden="true">/</li>
						<li>
							{section.url === url ? (
								section.title
							) : (
								<Link className={CRUMB} href={section.url as Route}>
									{section.title}
								</Link>
							)}
						</li>
					</>
				) : null}
			</ol>
		</nav>
	);
}

function PagerLink({
	direction,
	page,
}: {
	direction: "next" | "previous";
	page: DocsMenuPage;
}) {
	const next = direction === "next";
	return (
		<Link
			className={cn(
				"flex items-center gap-3 rounded-2xl bg-card p-4 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
				next && "flex-row-reverse text-right sm:col-start-2"
			)}
			href={page.url as Route}
		>
			{next ? (
				<ArrowRightIcon
					aria-hidden="true"
					className="size-4 shrink-0 text-brand-text"
				/>
			) : (
				<ArrowLeftIcon
					aria-hidden="true"
					className="size-4 shrink-0 text-brand-text"
				/>
			)}
			<span className="min-w-0 flex-1">
				<span className="block font-bold text-muted-foreground text-xs">
					{next ? "Next" : "Previous"}
				</span>
				<span className="block truncate font-semibold text-[15px]">
					{page.title}
				</span>
			</span>
		</Link>
	);
}

/**
 * One page of the docs: the way back up, the title, "On this page", the
 * article and the pages before and after it. `slug` is the path below
 * `/docs` (none for the docs home).
 */
export function DocsArticle({ slug }: { slug?: string[] }) {
	const page = docsSource.getPage(slug);
	if (!page) {
		notFound();
	}
	const Body = page.data.body;
	const place = docsPlace(page.url);
	const toc = page.data.toc.filter((item) => item.depth <= TOC_DEPTH);
	const hasToc = toc.length > 1;
	return (
		<div className="xl:grid xl:grid-cols-[minmax(0,1fr)_11rem] xl:gap-8">
			<article className="min-w-0">
				<Crumbs section={place.section} url={page.url} />
				<PageHeader
					description={page.data.description}
					title={page.data.title}
				/>
				{hasToc ? (
					<DocsTocFold className="mb-6 max-w-[44rem] xl:hidden" items={toc} />
				) : null}
				<div className="prose docs-prose docs-flush">
					<Body components={docsMdxComponents} />
				</div>
				{place.previous || place.next ? (
					<nav
						aria-label="More pages"
						className="mt-12 grid max-w-[44rem] gap-3 sm:grid-cols-2"
					>
						{place.previous ? (
							<PagerLink direction="previous" page={place.previous} />
						) : null}
						{place.next ? (
							<PagerLink direction="next" page={place.next} />
						) : null}
					</nav>
				) : null}
			</article>
			{hasToc ? (
				<aside className="hidden xl:block">
					<div className="sticky top-6 max-h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain pb-4 [scrollbar-width:thin]">
						<DocsToc items={toc} />
					</div>
				</aside>
			) : null}
		</div>
	);
}

/** The title, description and address of the page at `slug`, for <head>. */
export function docsMetadata(slug?: string[]): Metadata {
	const page = docsSource.getPage(slug);
	if (!page) {
		notFound();
	}
	return {
		alternates: { canonical: page.url },
		description: page.data.description,
		title: page.url === DOCS_ROUTE ? "Docs" : `${page.data.title} · Docs`,
	};
}
