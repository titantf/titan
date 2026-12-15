"use client";

import {
	Tabs,
	TabsContent,
	TabsList,
	TabsScroller,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import type { ReactNode } from "react";

/**
 * `<Tabs items={["JavaScript", "Python"]}>` of a docs page, drawn with the
 * site's own tabs. The first tab is open; a row wider than the column
 * scrolls sideways.
 */
export function DocsTabs({
	children,
	items,
}: {
	children: ReactNode;
	items: string[];
}) {
	return (
		<Tabs className="my-6 gap-4" defaultValue={items[0]}>
			<TabsScroller>
				<TabsList>
					{items.map((item) => (
						<TabsTrigger className="px-3" key={item} value={item}>
							{item}
						</TabsTrigger>
					))}
				</TabsList>
			</TabsScroller>
			{children}
		</Tabs>
	);
}

/** One panel of `DocsTabs`; `value` is its name in `items`. */
export function DocsTab({
	children,
	value,
}: {
	children: ReactNode;
	value: string;
}) {
	return (
		<TabsContent className="docs-flush text-base" value={value}>
			{children}
		</TabsContent>
	);
}
