"use client";

// The parts every staff case shows the same way, in its list and on its own
// page: Workshop votes, ban votes and ban appeals (#2002).
import { Button } from "@hype/ui/components/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { QueryError } from "@/components/site/query-state";

import { Panel } from "./surface";
import { useSeen } from "./use-seen";

/** A link in a staff case. */
export const CASE_LINK =
	"rounded-md underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/**
 * A case in a list, ready to read and answer. Its detail loads when the card
 * comes on screen, so a long list opens as fast as a short one.
 */
export function CaseCard<T>({
	children,
	errorTitle,
	folded = false,
	head,
	query,
}: {
	/** The case itself, once it is loaded. */
	children: (detail: T) => ReactNode;
	errorTitle: string;
	/** Only the head shows, with a button that opens the rest in place. */
	folded?: boolean;
	/** `detail` is undefined until the case is open and loaded. */
	head: (detail: T | undefined) => ReactNode;
	query: { queryFn: () => Promise<T>; queryKey: readonly unknown[] };
}) {
	const { ref, seen } = useSeen<HTMLDivElement>();
	const [shown, setShown] = useState(!folded);
	const { data, error, isLoadingError, isPending, refetch } = useQuery<T>({
		...query,
		enabled: seen && shown,
	});
	const detail = shown ? data : undefined;
	return (
		<div ref={ref}>
			<Panel className="grid gap-5">
				{head(detail)}
				{folded ? (
					<Button
						aria-expanded={shown}
						className="h-11 w-fit sm:h-8"
						onClick={() => setShown(!shown)}
						variant="outline"
					>
						{shown ? "Hide the case" : "Show the case"}
						<ChevronDownIcon
							aria-hidden
							className={cn(
								"transition-transform motion-reduce:transition-none",
								shown && "rotate-180"
							)}
						/>
					</Button>
				) : null}
				{detail === undefined ? null : children(detail)}
				{shown && isLoadingError ? (
					<QueryError
						error={error}
						onRetry={() => refetch()}
						title={errorTitle}
					/>
				) : null}
				{/* About a screen tall, as a case is: what stands below is out of view
				    already, so it does not jump when the case lands (#5643). */}
				{shown && isPending ? (
					<Skeleton className="h-[80svh] min-h-80 rounded-xl" />
				) : null}
			</Panel>
		</div>
	);
}

/** Tells the column how tall it is, for the place where it stays (below). */
function measured(column: HTMLDivElement) {
	const watch = new ResizeObserver(() =>
		column.style.setProperty("--column", `${column.offsetHeight}px`)
	);
	watch.observe(column);
	return () => watch.disconnect();
}

/** The case on the left; where it stands and the answer beside or below it. */
export function CaseColumns({
	aside,
	children,
}: {
	aside: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
			<div className="grid min-w-0 content-start gap-5">{children}</div>
			{/* It stays in view beside a long case. One taller than the window stays
			    with its end in view: no second scroll bar next to the page's own. */}
			<div
				className="grid min-w-0 content-start gap-4 lg:sticky lg:top-[min(5rem,calc(100dvh-var(--column,0px)-1rem))] lg:self-start"
				ref={measured}
			>
				{aside}
			</div>
		</div>
	);
}

/** One titled part of a case. */
export function CaseSection({
	actions,
	children,
	hint,
	title,
}: {
	actions?: ReactNode;
	children: ReactNode;
	hint?: string;
	title: string;
}) {
	return (
		<section className="grid min-w-0 gap-3">
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<h3 className="font-semibold text-sm">{title}</h3>
				{actions}
				{hint ? (
					<p className="w-full text-muted-foreground text-sm">{hint}</p>
				) : null}
			</div>
			{children}
		</section>
	);
}

/** A part of a case that opens on a press. */
export function FoldSection({
	children,
	open = false,
	title,
}: {
	children: ReactNode;
	/** Open from the start. */
	open?: boolean;
	title: string;
}) {
	return (
		<Collapsible className="min-w-0" defaultOpen={open}>
			<CollapsibleTrigger
				render={
					<Button
						className="group -ml-2.5 h-11 w-fit sm:h-7"
						size="sm"
						variant="ghost"
					/>
				}
			>
				{title}
				<ChevronDownIcon
					aria-hidden
					className="transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none"
				/>
			</CollapsibleTrigger>
			<CollapsibleContent>
				<div className="mt-2">{children}</div>
			</CollapsibleContent>
		</Collapsible>
	);
}
