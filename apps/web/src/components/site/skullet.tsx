"use client";

// Every loading state is drawn by Skullet (skullet.lochie.me): it lays the
// real component out unseen and draws a bar for each line of text and a
// block for each picture or control in its place, so nothing moves when the
// content lands. A component drawn from sample data only sets that layout:
// the sample is never shown, and a part inside it asks useIsSample() to skip
// its fetches, renders and pictures.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext } from "react";
import { Skeleton, SkulletProvider } from "skullet/react";

/**
 * Spread on an element Skullet should draw as one solid block while it
 * loads, even when it holds children. A spread keeps the linter happy with
 * the library's bare attribute name.
 */
export const SKULLET_BLOCK = { "skullet-block": "" } as const;

/**
 * The skeleton is the site's muted fill with a sweep a shade off it. Both
 * colours are the theme's own custom properties, so the one set follows the
 * light and dark themes on <html> by itself.
 */
const THEME = {
	light: {
		base: "var(--muted)",
		highlight: "color-mix(in oklch, var(--foreground) 7%, var(--muted))",
	},
};

/** Skullet's settings for the whole site; its inline script carries the page's CSP nonce. */
export function SiteSkullet({
	children,
	nonce,
}: {
	children: ReactNode;
	nonce?: string;
}) {
	return (
		<SkulletProvider mode="light" nonce={nonce} theme={THEME}>
			{children}
		</SkulletProvider>
	);
}

const SampleContext = createContext(false);

/** True inside a skeleton drawn from sample data: fetch, render and load nothing. */
export function useIsSample(): boolean {
	return useContext(SampleContext);
}

/**
 * Skullet's skeleton over what `children` draws from `data`; while `data` is
 * empty it is measured from `sample`, which is never shown.
 */
export function SkeletonOf<T>({
	children,
	className,
	data,
	error,
	label,
	sample,
}: {
	children: (value: T, isSample: boolean) => ReactNode;
	className?: string;
	data: T | null | undefined;
	/** Shown instead of the content when set. */
	error?: ReactNode;
	/** Read to screen readers while loading. */
	label: string;
	sample: T;
}) {
	return (
		<Skeleton
			className={className}
			data={data}
			error={error}
			label={label}
			sample={sample}
		>
			{(value) => (
				<SampleContext.Provider value={value === sample}>
					{children(value, value === sample)}
				</SampleContext.Provider>
			)}
		</Skeleton>
	);
}

let sampleQueries: QueryClient | undefined;

/**
 * The query cache of everything drawn from samples, apart from the site's:
 * a container seeds its query with the sample it was given, and in the real
 * cache the page would read that sample back as data. Nothing in it fetches.
 */
function sampleQueryClient(): QueryClient {
	sampleQueries ??= new QueryClient({
		defaultOptions: {
			mutations: { retry: false },
			queries: {
				enabled: false,
				retry: false,
				staleTime: Number.POSITIVE_INFINITY,
			},
		},
	});
	return sampleQueries;
}

/**
 * A route's loading screen: the real page drawn from layout samples under
 * Skullet's skeleton, so the page lands where its skeleton stood. The
 * samples are never shown, never reach the site's query cache and fetch
 * nothing; a part inside can still ask useIsSample().
 */
export function SampleSkeleton({
	children,
	className,
	id,
	label,
}: {
	children: ReactNode;
	className?: string;
	/** Skullet remembers the measured shape under this key. */
	id: string;
	/** Read to screen readers while loading. */
	label: string;
}) {
	return (
		<Skeleton className={className} id={id} label={label} loading>
			<SampleContext.Provider value={true}>
				<QueryClientProvider client={sampleQueryClient()}>
					{children}
				</QueryClientProvider>
			</SampleContext.Provider>
		</Skeleton>
	);
}

/**
 * One part whose own content is still coming (a picture being drawn, icons
 * being read): Skullet's skeleton over it while `loading`. Inside a sample it
 * is the part itself, which the outer skeleton already measures.
 */
export function LoadingPart({
	children,
	className,
	label,
	loading,
}: {
	children: ReactNode;
	className?: string;
	label: string;
	loading: boolean;
}) {
	const sample = useIsSample();
	if (sample) {
		return <div className={className}>{children}</div>;
	}
	return (
		<Skeleton className={className} label={label} loading={loading}>
			{children}
		</Skeleton>
	);
}
