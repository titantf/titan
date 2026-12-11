"use client";

import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { CircleAlertIcon } from "lucide-react";

import { ApiError } from "@/lib/api-client";

import { EmptyState, Panel } from "../kit/surface";

/** Loading rows of a staff list, in the shape of the table that replaces them. */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
	const keys = Array.from({ length: rows }, (_, n) => `row-${n}`);
	return (
		<Panel aria-busy="true" className="space-y-1 p-2" flush>
			<span className="sr-only">Loading</span>
			{keys.map((key) => (
				<div className="flex items-center gap-3 p-2" key={key}>
					<Skeleton className="h-10 w-16 shrink-0 rounded-md" />
					<div className="min-w-0 flex-1 space-y-1.5">
						<Skeleton className="h-4 w-2/5" />
						<Skeleton className="h-3 w-1/4" />
					</div>
					<Skeleton className="h-6 w-20 rounded-full" />
				</div>
			))}
		</Panel>
	);
}

/** A list that could not be loaded: what went wrong and a way to try again. */
export function ListError({
	error,
	onRetry,
	title,
}: {
	error: unknown;
	onRetry: () => void;
	title: string;
}) {
	const message =
		error instanceof ApiError || error instanceof Error
			? error.message
			: "Check your connection and try again.";
	return (
		<EmptyState
			action={
				<Button onClick={onRetry} size="sm" variant="secondary">
					Try again
				</Button>
			}
			hint={message}
			icon={CircleAlertIcon}
			title={title}
		/>
	);
}
