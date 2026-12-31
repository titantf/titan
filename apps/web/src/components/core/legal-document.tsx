import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SubNav } from "@/components/site/sub-nav";
import { TAP_TALL } from "@/lib/tap-area";

import { LegalToc, type LegalTocItem } from "./legal-toc";

/** One heading of a legal document; `id` is its anchor on the page. */
export interface LegalDocSection {
	body: ReactNode;
	id: string;
	title: string;
}

/** The three documents, in the order the footer lists them. */
const DOCUMENTS: { href: Route; title: string }[] = [
	{ href: "/terms", title: "Terms of Service" },
	{ href: "/privacy", title: "Privacy Policy" },
	{ href: "/rules", title: "Rules" },
];

/** The mailbox for data requests and privacy questions. */
export const PRIVACY_EMAIL = "privacy@titan.tf";

/** The mailbox for every other question about titan.tf. */
export const SUPPORT_EMAIL = "support@titan.tf";

/** A mailto link that shows the address itself. */
export function MailLink({ email }: { email: string }) {
	return <a href={`mailto:${email}`}>{email}</a>;
}

/** The company that runs titan.tf, as published on Ryu's legal pages. */
export const LEGAL_ENTITY = {
	address: "71 Ayer Rajah Cres., #02-18, Singapore 139951",
	name: "A Major Pte. Ltd.",
	uen: "202616096G",
} as const;

/** One sentence naming the company, for the top of a legal document. */
export function LegalEntityLine() {
	return (
		<>
			Titan is run by {LEGAL_ENTITY.name} (UEN {LEGAL_ENTITY.uen}), a company
			incorporated in Singapore
		</>
	);
}

/**
 * A plain table from `sm` up; on a phone each row is a card with the column
 * names as labels, so no column hides off the side of the screen.
 * The document's bullets and list indents (BODY) are not for these cards.
 */
export function LegalTable({
	head,
	rows,
}: {
	head: readonly string[];
	rows: readonly (readonly ReactNode[])[];
}) {
	return (
		<div className="not-prose my-4">
			<ul className="list-none! space-y-2 ps-0! sm:hidden">
				{rows.map((row, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: static rows that never reorder
					<li className="rounded-xl bg-muted/60 p-3! text-sm" key={i}>
						<dl className="space-y-1.5">
							{row.map((cell, j) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: static cells
								<div key={j}>
									<dt className="font-semibold text-foreground text-xs">
										{head[j]}
									</dt>
									<dd className="text-muted-foreground">{cell}</dd>
								</div>
							))}
						</dl>
					</li>
				))}
			</ul>
			<div className="hidden overflow-x-auto rounded-xl bg-muted/35 sm:block">
				<LegalTableGrid head={head} rows={rows} />
			</div>
		</div>
	);
}

function LegalTableGrid({
	head,
	rows,
}: {
	head: readonly string[];
	rows: readonly (readonly ReactNode[])[];
}) {
	return (
		<table className="w-full text-left text-sm">
			<thead className="bg-muted">
				<tr>
					{head.map((h) => (
						<th className="px-3 py-2 font-semibold" key={h} scope="col">
							{h}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{rows.map((row, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: static rows that never reorder
					<tr className="align-top even:bg-muted/60" key={i}>
						{row.map((cell, j) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: static cells
							<td className="px-3 py-2 text-muted-foreground" key={j}>
								{cell}
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

/**
 * The reading text, about 70 characters a line: plain paragraphs and lists in
 * the body face, links in the brand colour, no prose plugin (so printing a
 * dark page swaps to the light colours with the theme variables).
 */
const BODY =
	"text-[16px] text-foreground/85 leading-7 [&_a]:text-brand-text [&_a]:underline [&_a]:underline-offset-4 [&_li]:mt-2 [&_li]:ps-1 [&_li]:marker:text-muted-foreground [&_p]:mb-5 [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:mb-5 [&_ul]:list-disc [&_ul]:ps-5";

const H2 =
	"mt-12 mb-4 scroll-mt-6 text-pretty font-semibold text-[22px] text-foreground leading-tight tracking-tight md:scroll-mt-10 md:text-2xl";

/** "7 December 2026" from "2026-12-07", the same on server and browser. */
const formatDate = (iso: string) =>
	new Intl.DateTimeFormat("en-GB", {
		dateStyle: "long",
		timeZone: "UTC",
	}).format(new Date(`${iso}T00:00:00Z`));

/** The three documents as the page's sections, above the title. */
function DocumentLinks({ current }: { current: Route }) {
	return (
		<SubNav
			items={DOCUMENTS.map((d) => ({
				active: d.href === current,
				href: d.href,
				title: d.title,
			}))}
			label="Legal documents"
		/>
	);
}

/**
 * The shared layout of /terms, /privacy and /rules, after Ryu's legal pages:
 * title and date, the numbered sections in a reading column, and the
 * contents in a sticky column beside it from `xl` (folded under the title
 * below that), then the contact route. Printing drops the site around it and
 * the contents (legal.css).
 */
export function LegalDocument({
	current,
	intro,
	sections,
	title,
	updated,
}: {
	/** This page's own href, marked in the document links. */
	current: Route;
	intro: ReactNode;
	sections: readonly LegalDocSection[];
	title: string;
	/** The day the text last changed, as YYYY-MM-DD. */
	updated: string;
}) {
	const toc: LegalTocItem[] = [
		...sections.map((s, i) => ({ id: s.id, label: `${i + 1}. ${s.title}` })),
		{ id: "contact", label: `${sections.length + 1}. Contact` },
	];
	return (
		<div data-legal-doc="">
			<PageContainer className="max-w-[44rem] pb-24 xl:grid xl:max-w-[62rem] xl:grid-cols-[minmax(0,40rem)_15rem] xl:gap-16">
				<article className="min-w-0">
					<header className="mb-10">
						<div data-legal-screen="">
							<DocumentLinks current={current} />
						</div>
						<PageHeader
							className="pb-0"
							description={
								<>
									Updated <time dateTime={updated}>{formatDate(updated)}</time>
								</>
							}
							title={title}
						/>
						<div className="mt-8 text-[18px] text-foreground/80 leading-8 [&_p]:mb-0">
							{intro}
						</div>
						<details
							className="group/toc mt-8 rounded-2xl bg-muted/60 xl:hidden"
							data-legal-screen=""
						>
							<summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 font-semibold text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
								Contents
								<ChevronDownIcon
									aria-hidden="true"
									className="size-4 text-muted-foreground transition-transform group-open/toc:rotate-180 motion-reduce:transition-none"
								/>
							</summary>
							<ol className="space-y-0.5 px-2 pb-3">
								{toc.map((item) => (
									<li key={item.id}>
										<a
											className="block rounded-lg px-2 py-1.5 pointer-coarse:py-[11px] text-[15px] text-foreground/80 hover:bg-foreground/5 hover:text-foreground"
											href={`#${item.id}`}
										>
											{item.label}
										</a>
									</li>
								))}
							</ol>
						</details>
					</header>
					<div className={BODY}>
						{sections.map((s, i) => (
							<section aria-labelledby={s.id} key={s.id}>
								<h2 className={H2} id={s.id}>
									{toc[i]?.label}
								</h2>
								{s.body}
							</section>
						))}
						<section aria-labelledby="contact">
							<h2 className={H2} id="contact">
								{toc.at(-1)?.label}
							</h2>
							<p>
								Questions about this page go to{" "}
								<MailLink email={SUPPORT_EMAIL} />. Data requests and privacy
								questions go to <MailLink email={PRIVACY_EMAIL} />. If you are
								signed in, you can also{" "}
								<Link href="/tickets/new">open a support ticket</Link>.
							</p>
							<p>
								By post: {LEGAL_ENTITY.name}, {LEGAL_ENTITY.address}.
							</p>
						</section>
					</div>
					<div
						className="mt-14 space-y-3 rounded-2xl bg-muted/50 p-5"
						data-legal-screen=""
					>
						<p className="font-semibold text-[15px]">Read with this page</p>
						<nav
							aria-label="Other documents"
							className="flex flex-wrap gap-x-5 gap-y-1 text-[15px]"
						>
							{DOCUMENTS.filter((d) => d.href !== current).map((d) => (
								<Link
									className={cn(
										TAP_TALL,
										"text-brand-text underline-offset-4 hover:underline"
									)}
									href={d.href}
									key={d.href}
								>
									{d.title}
								</Link>
							))}
						</nav>
					</div>
				</article>
				<aside
					aria-label="Table of contents"
					className="hidden xl:block"
					data-legal-screen=""
					data-legal-toc=""
				>
					{/* Clears the top by the page-top gap, as the page itself does. */}
					<div className="sticky top-10 max-h-[calc(100dvh-5rem)] overflow-y-auto pb-6">
						<p className="mb-3 font-bold font-display text-[13px] text-muted-foreground uppercase tracking-[0.1em]">
							Contents
						</p>
						<LegalToc items={toc} />
					</div>
				</aside>
			</PageContainer>
		</div>
	);
}
