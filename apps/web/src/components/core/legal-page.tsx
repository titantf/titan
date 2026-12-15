import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";

import { docsUrl } from "./docs-link";

export interface LegalSection {
	anchor: string;
	summary: string;
	title: string;
}

/**
 * Summary page for a document whose full text lives in the docs app.
 * `children` render under the section cards, in the same page column.
 */
export function LegalPage({
	title,
	revised,
	intro,
	docPath,
	sections,
	children,
}: {
	title: string;
	revised?: string;
	intro: string;
	docPath: string;
	sections: LegalSection[];
	children?: ReactNode;
}) {
	const href = docsUrl(docPath);
	return (
		<PageContainer>
			<PageHeader
				actions={
					<Link
						className={buttonVariants({ size: "sm", variant: "outline" })}
						href={href as Route}
					>
						Read the full text
					</Link>
				}
				description={revised ? `${intro} Revised ${revised}.` : intro}
				title={title}
			/>
			<div className="grid gap-3 md:grid-cols-2">
				{sections.map((s) => (
					<Card key={s.anchor} size="sm">
						<CardHeader>
							<CardTitle>
								<a className="hover:underline" href={`${href}#${s.anchor}`}>
									{s.title}
								</a>
							</CardTitle>
						</CardHeader>
						<CardContent className="text-muted-foreground text-sm">
							{s.summary}
						</CardContent>
					</Card>
				))}
			</div>
			{children}
		</PageContainer>
	);
}
