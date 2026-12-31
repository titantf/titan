"use client";

import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { type ReactNode, useMemo } from "react";

import { type Operation, type PackedMenu, unpackMenu } from "@/lib/menu-tree";

/** A method's colour, as in fumadocs' own API pages. */
const METHOD_CLASS: Record<string, string> = {
	DELETE: "text-red-600 dark:text-red-400",
	GET: "text-green-600 dark:text-green-400",
	HEAD: "text-green-600 dark:text-green-400",
	PATCH: "text-orange-600 dark:text-orange-400",
	POST: "text-blue-600 dark:text-blue-400",
	PUT: "text-yellow-600 dark:text-yellow-400",
	QUERY: "text-cyan-600 dark:text-cyan-400",
};

/** An API reference row: the title, and the method at the end of the line. */
function operationLabel({ deprecated, method, title }: Operation): ReactNode {
	const name = method.toUpperCase();
	return (
		<>
			{deprecated ? (
				<span className="fd-page-tree-item-name line-through">{title}</span>
			) : (
				title
			)}{" "}
			<span
				className={`ms-auto text-nowrap font-medium font-mono text-xs ${METHOD_CLASS[name] ?? "text-fd-muted-foreground"}`}
			>
				{name}
			</span>
		</>
	);
}

/** The docs' frame: the menu arrives packed (lib/menu-tree) and opens here. */
export function DocsMenuLayout({
	children,
	menu,
	...options
}: BaseLayoutProps & { children: ReactNode; menu: PackedMenu }) {
	const tree = useMemo(() => unpackMenu(menu, operationLabel), [menu]);
	return (
		<DocsLayout tree={tree} {...options}>
			{children}
		</DocsLayout>
	);
}
