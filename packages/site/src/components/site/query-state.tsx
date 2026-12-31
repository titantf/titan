"use client";

import { isSetupNeeded } from "@hype/contracts/two-step";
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

import { FullSignIn } from "@/components/site/full-sign-in";
import { SkeletonOf } from "@/components/site/skullet";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { ApiError, isUnauthorized } from "@/lib/api-client";
import { needsFullSignIn } from "@/lib/full-sign-in";
import { isTwoStepRefusal, openTwoStep } from "@/lib/two-step-confirm";

/** What two-step sign-in (#484) closed: the way to open it, then load again. */
function TwoStepButton({
	error,
	onOpened,
}: {
	error: unknown;
	onOpened?: () => void;
}) {
	return (
		<Button
			onClick={async () => {
				if (await openTwoStep(error)) {
					onOpened?.();
				}
			}}
			size="sm"
		>
			{isSetupNeeded(error) ? "Set it up" : "Confirm it's you"}
		</Button>
	);
}

/**
 * Why a load failed, in the server's own words. An answer that is not the
 * API's (a proxy's page while the site restarts) only has a status text such
 * as "Bad Gateway" or "Request failed (502)", which tells a player nothing.
 * Except HTTP_WEB_PAGE: the client's own text says it is the player's network.
 */
export function failureText(error: unknown): string {
	if (
		error instanceof ApiError &&
		error.code.startsWith("HTTP_") &&
		error.code !== "HTTP_WEB_PAGE"
	) {
		return "Something went wrong on our side. Please try again in a moment.";
	}
	return error instanceof Error ? error.message : "Please try again.";
}

/**
 * "Couldn't load …" state with a Retry button (`refetch` of the query).
 * What two-step sign-in closed for a staff member also gets the button that
 * opens it. What the in-game sign-in may not load is no failure: it offers
 * "Continue with Steam" (#1561). An ended session offers the sign-in back to
 * this page: Retry would only fail again (#2275). `className` replaces the dashed frame (a
 * filled panel: `bg-tint`).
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
	if (needsFullSignIn(error)) {
		return <FullSignIn className={className} />;
	}
	if (isUnauthorized(error)) {
		return (
			<Empty className={className}>
				<EmptyHeader>
					<EmptyTitle>You are signed out</EmptyTitle>
					<EmptyDescription>Sign in to see this.</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<SteamSignInButton />
				</EmptyContent>
			</Empty>
		);
	}
	const twoStep = isTwoStepRefusal(error);
	return (
		<Empty className={className}>
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{failureText(error)}</EmptyDescription>
			</EmptyHeader>
			{onRetry || twoStep ? (
				<EmptyContent className="flex-row flex-wrap justify-center">
					{twoStep ? <TwoStepButton error={error} onOpened={onRetry} /> : null}
					{onRetry ? (
						<Button onClick={onRetry} size="sm" variant="outline">
							Retry
						</Button>
					) : null}
				</EmptyContent>
			) : null}
		</Empty>
	);
}

/**
 * A query's error while it has nothing to show, for `QueryState`'s `error`.
 * TanStack Query keeps what it read when a quiet refresh or a further page
 * fails, and sets `error` beside it: with `query.error` itself, one failed
 * request replaced the whole list on screen by the error. The end of the list
 * (`InfiniteEnd`) says that a further page failed.
 */
export const firstLoadError = (query: {
	data?: unknown;
	error: unknown;
}): unknown => (query.data === undefined ? query.error : null);

/**
 * Standard query rendering: loading → skeleton, error → retryable error,
 * empty → empty state, otherwise children. Pass the TanStack Query result's
 * `isPending` and `refetch`, and its error through `firstLoadError`.
 * @example
 * <QueryState loading={q.isPending} error={firstLoadError(q)} onRetry={q.refetch}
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
	errorClassName,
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
	/** Replaces the error's frame (see `QueryError`). */
	errorClassName?: string;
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
		return (
			<QueryError
				className={errorClassName}
				error={error}
				onRetry={onRetry}
				title={errorTitle}
			/>
		);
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
