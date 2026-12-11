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

import { SkeletonOf } from "@/components/site/skullet";
import { ApiError } from "@/lib/api-client";

/**
 * "Couldn't load …" state with a Retry button (`refetch` of the query).
 * `className` replaces the dashed frame (a filled panel: `bg-tint`).
 */
export function QueryError({
	className = "border border-dashed",
	error,
	onRetry,
	title = "Couldn't load this",
}: {
	className?: string;
	error?: unknown;
	onRetry?: () => void;
	title?: string;
}) {
	const message =
		error instanceof ApiError || error instanceof Error
			? error.message
			: "Please try again.";
	return (
		<Empty className={className}>
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{message}</EmptyDescription>
			</EmptyHeader>
			{onRetry ? (
				<EmptyContent>
					<Button onClick={onRetry} size="sm" variant="outline">
						Retry
					</Button>
				</EmptyContent>
			) : null}
		</Empty>
	);
}

/**
 * Standard query rendering: loading → skeleton, error → retryable error,
 * empty → empty state, otherwise children. Pass the TanStack Query result's
 * `isPending`, `error` and `refetch`.
 * @example
 * <QueryState loading={q.isPending} error={q.error} onRetry={q.refetch}
 *   isEmpty={!q.data?.items.length} skeleton={<SkeletonList count={5} className="h-12" />}
 *   empty={<Empty…/>}>{…}</QueryState>
 */
export function QueryState({
	loading,
	error,
	onRetry,
	errorTitle,
	isEmpty,
	skeleton,
	empty,
	children,
}: {
	loading: boolean;
	error?: unknown;
	onRetry?: () => void;
	errorTitle?: string;
	isEmpty: boolean;
	skeleton: ReactNode;
	empty: ReactNode;
	children: ReactNode;
}) {
	if (loading) {
		return skeleton;
	}
	if (error) {
		return <QueryError error={error} onRetry={onRetry} title={errorTitle} />;
	}
	if (isEmpty) {
		return empty;
	}
	return children;
}

/**
 * A query drawn by Skullet (components/site/skullet.tsx). While it loads,
 * `children` is laid out unseen from `sample` and a skeleton of that exact
 * layout stands in its place, so nothing moves when the data lands; the
 * sample is never shown. Failed: the retryable error. Loaded with nothing
 * in it: `empty`. Pass the TanStack Query result's `data`, `isPending`,
 * `error` and `refetch`.
 * @example
 * <QueryView data={q.data} loading={q.isPending} error={q.error}
 *   onRetry={q.refetch} sample={SAMPLE_ORDERS} label="Loading your orders"
 *   isEmpty={(page) => page.items.length === 0} empty={<Empty…/>}>
 *   {(page) => <OrderList orders={page.items} />}
 * </QueryView>
 */
export function QueryView<T>({
	children,
	className,
	data,
	empty,
	error,
	errorTitle,
	isEmpty,
	label,
	loading,
	onRetry,
	sample,
}: {
	/** Draws the content; `isSample` is true while it only sets the skeleton's layout. */
	children: (value: T, isSample: boolean) => ReactNode;
	className?: string;
	data: T | null | undefined;
	/** Shown when the loaded data holds nothing (see `isEmpty`). */
	empty?: ReactNode;
	error?: unknown;
	errorTitle?: string;
	/** True when the loaded data holds nothing to show. */
	isEmpty?: (value: T) => boolean;
	/** Read to screen readers while loading: "Loading your orders". */
	label: string;
	/** The query's `isPending`; without it, loading lasts while `data` is empty. */
	loading?: boolean;
	onRetry?: () => void;
	/** Layout only: the same shape as `data`, with made-up values that are never shown. */
	sample: T;
}) {
	const value = loading ? undefined : (data ?? undefined);
	if (error && value === undefined) {
		return <QueryError error={error} onRetry={onRetry} title={errorTitle} />;
	}
	if (value !== undefined && isEmpty?.(value)) {
		return empty ?? null;
	}
	return (
		<SkeletonOf
			className={className}
			data={value}
			label={label}
			sample={sample}
		>
			{children}
		</SkeletonOf>
	);
}

/** `count` identical skeleton blocks. */
export function SkeletonList({
	count,
	className,
}: {
	count: number;
	className: string;
}) {
	const keys = Array.from({ length: count }, (_, n) => `skeleton-${n}`);
	return (
		<>
			{keys.map((key) => (
				<Skeleton className={className} key={key} />
			))}
		</>
	);
}
