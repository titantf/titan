"use client";

import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import type { ReactNode } from "react";

import { ApiError } from "@/lib/api-client";

import type { Block } from "./types";

/** "Couldn't load" inside a panel: a filled block with the reason and Retry. */
export function BlockError({
	what,
	error,
	onRetry,
}: {
	/** What failed, as in "Couldn't load the price history". */
	what: string;
	error: unknown;
	onRetry: () => void;
}) {
	return (
		<div
			className="mx-2 flex flex-col items-center gap-2 rounded-xl bg-muted px-4 py-6 text-center"
			role="alert"
		>
			<p className="font-medium text-sm">Couldn't load {what}</p>
			<p className="text-muted-foreground text-xs">
				{error instanceof ApiError || error instanceof Error
					? error.message
					: "Please try again."}
			</p>
			<Button onClick={onRetry} size="sm" variant="outline">
				Retry
			</Button>
		</div>
	);
}

/**
 * One block of the item page in every state: rows of skeleton while its first
 * read is on the way, the error with Retry when it failed with nothing to
 * show, otherwise the block (which draws its own empty state).
 */
export function BlockBody<T>({
	block,
	what,
	rows = 3,
	children,
}: {
	block: Block<T>;
	what: string;
	rows?: number;
	children: (data: T) => ReactNode;
}) {
	if (block.data !== undefined) {
		return children(block.data);
	}
	if (block.error) {
		return <BlockError error={block.error} onRetry={block.retry} what={what} />;
	}
	return (
		<div aria-busy="true" className="space-y-2 px-4 py-2">
			{Array.from({ length: rows }, (_, n) => `row-${n}`).map((key) => (
				<Skeleton className="h-7" key={key} />
			))}
		</div>
	);
}
