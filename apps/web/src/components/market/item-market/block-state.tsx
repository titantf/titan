"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import type { ReactNode } from "react";

import { failureText } from "@/components/site/query-state";
import { useT } from "@/i18n/provider";

import type { Block } from "./types";

/**
 * "Couldn't load" of one block: `QueryError` in the viewer's language. It
 * stands on the card it is in; outside a card, `className` gives it one.
 */
export function BlockError({
	className,
	title,
	error,
	onRetry,
}: {
	className?: string;
	/** What failed, a whole sentence: "Couldn't load the price history". */
	title: string;
	error: unknown;
	onRetry: () => void;
}) {
	const t = useT();
	return (
		<Empty className={className} role="alert">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{t(failureText(error))}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button onClick={onRetry} size="sm" variant="outline">
					{t("Retry")}
				</Button>
			</EmptyContent>
		</Empty>
	);
}

/**
 * One block of the item page in every state: rows of skeleton while its first
 * read is on the way, the error with Retry when it failed with nothing to
 * show, otherwise the block (which draws its own empty state).
 */
export function BlockBody<T>({
	block,
	title,
	rows = 3,
	children,
}: {
	block: Block<T>;
	title: string;
	rows?: number;
	children: (data: T) => ReactNode;
}) {
	if (block.data !== undefined) {
		return children(block.data);
	}
	if (block.error) {
		return (
			<BlockError error={block.error} onRetry={block.retry} title={title} />
		);
	}
	return (
		<div aria-busy="true" className="space-y-2 px-4 py-2">
			{Array.from({ length: rows }, (_, n) => `row-${n}`).map((key) => (
				<Skeleton className="h-7" key={key} />
			))}
		</div>
	);
}
