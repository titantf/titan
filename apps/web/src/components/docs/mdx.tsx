import {
	AccordionContent,
	AccordionItem,
	Accordion as AccordionRoot,
	AccordionTrigger,
} from "@hype/ui/components/accordion";
import { cn } from "@hype/ui/lib/utils";
import { InfoIcon, TriangleAlertIcon } from "lucide-react";
import type { MDXComponents } from "mdx/types";
import type { Route } from "next";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import { isAppPath, isOwnUrl, sitePathOf } from "@/lib/docs/shared";

import { CodeBlock } from "./code-block";
import { DocsTab, DocsTabs } from "./docs-tabs";
import { Figure } from "./figure";
import { Mermaid } from "./mermaid";

/**
 * What the docs' MDX files are drawn with on this site: the site's own
 * panels, tabs and accordions in the reader's colours, with no outlines
 * (surfaces read by fill). The files are shared with the docs app
 * (apps/fumadocs), so every tag they use has an entry here.
 */

type LinkProps = Pick<
	ComponentProps<"a">,
	"children" | "className" | "href" | "title"
>;

/**
 * A link in the text: pages of this site load in place, our other sites
 * (titan.tf subdomains) in the same tab, third-party sites in a new tab.
 */
function DocLink({ children, className, href = "", title }: LinkProps) {
	const path = isAppPath(href) ? href : sitePathOf(href);
	if (path) {
		return (
			<Link className={className} href={path as Route} title={title}>
				{children}
			</Link>
		);
	}
	if (href.startsWith("#") || isOwnUrl(href)) {
		return (
			<a className={className} href={href} title={title}>
				{children}
			</a>
		);
	}
	return (
		<a
			className={className}
			href={href}
			rel="noopener noreferrer"
			target="_blank"
			title={title}
		>
			{children}
		</a>
	);
}

/** `<SiteLink href="/commands" />`: a page of this site, named by its path. */
function SiteLink({ children, href }: { children?: ReactNode; href: string }) {
	return <Link href={href as Route}>{children ?? href}</Link>;
}

type HeadingProps = ComponentProps<"h2">;

/** A section heading with its own address: "#" beside it links to it. */
function heading(Tag: "h2" | "h3" | "h4") {
	return function Heading({ children, className, id, ...props }: HeadingProps) {
		return (
			<Tag
				{...props}
				className={cn("group/heading scroll-mt-20 lg:scroll-mt-8", className)}
				id={id}
			>
				{children}
				{id ? (
					<a
						aria-label="Link to this section"
						className="docs-anchor"
						href={`#${id}`}
					>
						#
					</a>
				) : null}
			</Tag>
		);
	};
}

/** A table scrolls sideways inside its panel; the page never does. */
function Table(props: ComponentProps<"table">) {
	return (
		<div className="docs-table">
			<table {...props} />
		</div>
	);
}

const CALLOUT_ICON = {
	error: TriangleAlertIcon,
	info: InfoIcon,
	warn: TriangleAlertIcon,
	warning: TriangleAlertIcon,
} as const;

/** A notice in the text: a soft fill in its colour, no outline, no side bar. */
function Callout({
	children,
	title,
	type = "info",
}: {
	children: ReactNode;
	title?: ReactNode;
	type?: keyof typeof CALLOUT_ICON;
}) {
	const Icon = CALLOUT_ICON[type] ?? InfoIcon;
	return (
		<div className="docs-callout" data-type={type === "info" ? "info" : "warn"}>
			<Icon aria-hidden="true" className="docs-callout-icon" />
			<div className="docs-flush min-w-0 flex-1">
				{title ? <p className="docs-callout-title">{title}</p> : null}
				{children}
			</div>
		</div>
	);
}

function Steps({ children }: { children: ReactNode }) {
	return <div className="docs-steps">{children}</div>;
}

function Step({ children }: { children: ReactNode }) {
	return <div className="docs-step docs-flush">{children}</div>;
}

function Cards({ children }: { children: ReactNode }) {
	return (
		<div className="not-prose my-6 grid gap-3 sm:grid-cols-2">{children}</div>
	);
}

const CARD = "block rounded-2xl bg-card p-4";

/** A tile that leads to a page, or (without `href`) holds a short note. */
function Card({
	children,
	description,
	href,
	title,
}: {
	children?: ReactNode;
	description?: ReactNode;
	href?: string;
	title: ReactNode;
}) {
	const body = (
		<>
			<p className="font-semibold text-[15px]">{title}</p>
			{description ? (
				<p className="mt-1 text-muted-foreground text-sm">{description}</p>
			) : null}
			{children ? (
				<div className="mt-1.5 space-y-2 text-muted-foreground text-sm [&_strong]:font-semibold [&_strong]:text-foreground">
					{children}
				</div>
			) : null}
		</>
	);
	if (!href) {
		return <div className={CARD}>{body}</div>;
	}
	const link = cn(
		CARD,
		"outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
	);
	const path = isAppPath(href) ? href : sitePathOf(href);
	if (path) {
		return (
			<Link className={link} href={path as Route}>
				{body}
			</Link>
		);
	}
	return isOwnUrl(href) ? (
		<a className={link} href={href}>
			{body}
		</a>
	) : (
		<a className={link} href={href} rel="noopener noreferrer" target="_blank">
			{body}
		</a>
	);
}

function Accordions({
	children,
	type,
}: {
	children: ReactNode;
	type?: "multiple" | "single";
}) {
	return (
		<AccordionRoot className="docs-accordions" multiple={type === "multiple"}>
			{children}
		</AccordionRoot>
	);
}

function Accordion({
	children,
	id,
	title,
}: {
	children: ReactNode;
	id?: string;
	title: string;
}) {
	return (
		<AccordionItem
			className="rounded-2xl not-last:border-b-0 bg-card px-4"
			id={id}
			value={id ?? title}
		>
			<AccordionTrigger className="py-3.5 text-[15px]">
				{title}
			</AccordionTrigger>
			<AccordionContent className="docs-flush pb-4 text-[15px]">
				{children}
			</AccordionContent>
		</AccordionItem>
	);
}

export const docsMdxComponents = {
	a: DocLink,
	Accordion,
	Accordions,
	Callout,
	Card,
	Cards,
	Figure,
	h2: heading("h2"),
	h3: heading("h3"),
	h4: heading("h4"),
	Mermaid,
	pre: CodeBlock,
	SiteLink,
	Step,
	Steps,
	Tab: DocsTab,
	Tabs: DocsTabs,
	table: Table,
} satisfies MDXComponents;
