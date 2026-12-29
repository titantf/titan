"use client";

import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon, FileTextIcon, SearchIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import type {
	DocsMenuEntry,
	DocsMenuGroup,
	DocsMenuPage,
} from "@/lib/docs/menu";
import {
	DOCS_SEARCH_MAX_QUERY,
	isSamePage,
	normalizeSearchQuery,
} from "@/lib/docs/shared";

import { DocsSearchResults } from "./docs-search";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * A row of the menu: the same pill the site's drawer uses for its links, 44px
 * high for a finger (in pixels: the page's rem is under 16px on a phone).
 */
const ROW = cn(
	"flex min-h-9 pointer-coarse:min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded-full px-3 py-1.5 text-left text-[15px]",
	FOCUS
);

const PAGE = cn(
	"flex pointer-coarse:min-h-[44px] items-center gap-1.5 rounded-full py-1.5 pr-3 pl-11 text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground",
	FOCUS
);

function PageRow({
	onNavigate,
	page,
	pathname,
}: {
	onNavigate?: () => void;
	page: DocsMenuPage;
	pathname: string;
}) {
	if (page.otherApp) {
		// Ours, on the docs app's origin: a full page load in this same tab.
		return (
			<li>
				<a className={PAGE} href={page.url} onClick={onNavigate}>
					{page.title}
				</a>
			</li>
		);
	}
	const current = isSamePage(page.url, pathname);
	return (
		<li>
			<Link
				aria-current={current ? "page" : undefined}
				className={cn(
					PAGE,
					current && "bg-muted font-semibold text-foreground"
				)}
				href={page.url as Route}
				onClick={onNavigate}
			>
				{page.title}
			</Link>
		</li>
	);
}

/** A page of the docs, or a folder with its pages under it. */
function Entry({
	entry,
	onNavigate,
	pathname,
}: {
	entry: DocsMenuEntry;
	onNavigate?: () => void;
	pathname: string;
}) {
	const current = entry.url ? isSamePage(entry.url, pathname) : false;
	const inSection =
		current || entry.pages.some((page) => isSamePage(page.url, pathname));
	// The folder you are reading is open; any other opens and closes by hand.
	const [byHand, setByHand] = useState<boolean | null>(null);
	const open = byHand ?? inSection;
	const folder = entry.pages.length > 0;
	const body = (
		<>
			<span
				className={cn(
					"grid size-5 shrink-0 place-items-center [&_svg]:size-[18px]",
					inSection ? "text-brand-text" : "text-muted-foreground"
				)}
			>
				{entry.icon ?? <FileTextIcon aria-hidden="true" />}
			</span>
			<span className="min-w-0 break-words leading-snug">{entry.title}</span>
		</>
	);
	const chevron = (
		<ChevronDownIcon
			aria-hidden="true"
			className={cn("size-4 transition-transform", open && "rotate-180")}
		/>
	);
	return (
		<li>
			<div
				className={cn(
					"flex items-center rounded-full transition-colors hover:bg-muted",
					current && "bg-muted",
					inSection && "font-semibold"
				)}
			>
				{entry.url ? (
					<Link
						aria-current={current ? "page" : undefined}
						className={ROW}
						href={entry.url as Route}
						onClick={onNavigate}
					>
						{body}
					</Link>
				) : (
					<button
						aria-expanded={open}
						className={ROW}
						onClick={() => setByHand(!open)}
						type="button"
					>
						{body}
						<span className="ml-auto text-muted-foreground">{chevron}</span>
					</button>
				)}
				{folder && entry.url ? (
					<button
						aria-expanded={open}
						aria-label={`${open ? "Hide" : "Show"} the ${entry.title} pages`}
						className={cn(
							"grid size-9 pointer-coarse:size-[44px] shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground",
							FOCUS
						)}
						onClick={() => setByHand(!open)}
						type="button"
					>
						{chevron}
					</button>
				) : null}
			</div>
			{folder && open ? (
				<ul className="mt-0.5 mb-2 space-y-0.5">
					{entry.pages.map((page) => (
						<PageRow
							key={page.url}
							onNavigate={onNavigate}
							page={page}
							pathname={pathname}
						/>
					))}
				</ul>
			) : null}
		</li>
	);
}

/**
 * The docs' own menu: a search field over every page of the docs, in the
 * groups and order of the content's `meta.json` files. It stands beside the
 * article on a wide screen and opens as a drawer on a phone (DocsMenuSheet);
 * the site's rail stays the way around the rest of the site. While the
 * search field has text, the results take the menu's place.
 */
export function DocsMenu({
	className,
	groups,
	onNavigate,
}: {
	className?: string;
	groups: DocsMenuGroup[];
	/** Called when a link is followed (the drawer closes). */
	onNavigate?: () => void;
}) {
	const pathname = usePathname();
	const [query, setQuery] = useState("");
	const searching = normalizeSearchQuery(query).length > 0;
	return (
		<nav aria-label="Docs" className={className}>
			<div className="relative">
				<SearchIcon
					aria-hidden="true"
					className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					aria-label="Search the docs"
					className="h-10 pointer-coarse:h-[44px] rounded-full pl-10 text-base md:text-sm"
					maxLength={DOCS_SEARCH_MAX_QUERY}
					onChange={(event) => setQuery(event.target.value)}
					placeholder="Search the docs"
					type="search"
					value={query}
				/>
			</div>
			{searching ? (
				<DocsSearchResults
					onNavigate={() => {
						setQuery("");
						onNavigate?.();
					}}
					query={query}
				/>
			) : (
				groups.map((group) => (
					<div className="pt-3" key={group.title ?? "home"}>
						{group.title ? (
							<p className="px-3 pt-2 pb-1.5 font-bold text-muted-foreground text-xs">
								{group.title}
							</p>
						) : null}
						<ul className="space-y-0.5">
							{group.entries.map((entry) => (
								<Entry
									entry={entry}
									key={entry.url ?? entry.title}
									onNavigate={onNavigate}
									pathname={pathname}
								/>
							))}
						</ul>
					</div>
				))
			)}
		</nav>
	);
}
