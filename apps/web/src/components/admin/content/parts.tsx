"use client";

import type {
	StaffPersonRef,
	StaffRemovalFields,
} from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@hype/ui/components/sheet";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { ExternalLinkIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SkeletonOf } from "@/components/site/skullet";
import { errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { formatUtcDateTime } from "@/lib/utc";

import { StatusPill } from "../kit/status-pill";
import { EmptyState, Panel } from "../kit/surface";

/** Toast for a failed action: the server's own words when it gave any. */
export const fail = (fallback: string) => (error: unknown) =>
	toast.error(errorMessage(error, fallback));

/** Placeholder rows while the first page of a list loads. */
export function ListSkeleton({ rows = 8 }: { rows?: number }) {
	const keys = Array.from({ length: rows }, (_, n) => `row-${n}`);
	return (
		<Panel aria-busy="true" className="space-y-1 p-2" flush>
			<span className="sr-only">Loading</span>
			{keys.map((key) => (
				<div className="flex items-center gap-3 p-2" key={key}>
					<Skeleton className="hidden size-9 shrink-0 rounded-full md:block" />
					<div className="min-w-0 flex-1 space-y-1.5">
						<Skeleton className="h-3.5 w-3/5" />
						<Skeleton className="h-3 w-2/5" />
					</div>
					<Skeleton className="hidden h-3.5 w-28 md:block" />
					<Skeleton className="h-6 w-24 rounded-full" />
				</div>
			))}
		</Panel>
	);
}

/** A list that did not load: what went wrong and a way to try again. */
export function ListError({
	title,
	error,
	onRetry,
}: {
	title: string;
	error: unknown;
	onRetry: () => void;
}) {
	return (
		<EmptyState
			action={
				<Button onClick={onRetry} variant="secondary">
					Try again
				</Button>
			}
			hint={errorMessage(error, "Check your connection and try again.")}
			icon={TriangleAlertIcon}
			title={title}
		/>
	);
}

/**
 * State of a piece of content. Removed by staff is red with the reason under
 * it; deleted by its author (or the profile owner) is grey; visible is plain
 * text, so a list of normal rows stays quiet.
 */
export function RemovalState({
	row,
	authorId,
	withReason = true,
	className,
}: {
	row: StaffRemovalFields;
	/** To tell "deleted by its author" from "deleted by the profile owner". */
	authorId?: string | null;
	withReason?: boolean;
	className?: string;
}) {
	if (row.state === "visible") {
		return (
			<span className={cn("text-muted-foreground", className)}>Visible</span>
		);
	}
	if (row.state === "removedByAuthor") {
		const byOwner =
			Boolean(authorId && row.removedBy) && row.removedBy?.id !== authorId;
		return (
			<StatusPill className={className} tone="neutral">
				{byOwner ? "Deleted by profile owner" : "Deleted by author"}
			</StatusPill>
		);
	}
	const reason = row.removalReason ?? "No reason given";
	return (
		<span className={cn("block", className)}>
			<StatusPill tone="bad">Removed by staff</StatusPill>
			{withReason ? (
				<span
					className="mt-1 block max-w-40 truncate text-muted-foreground text-xs md:max-w-56"
					title={reason}
				>
					{reason}
				</span>
			) : null}
		</span>
	);
}

/** "Removed by Mira on 3 Dec 2026, 14:05 UTC" for the detail sheet. */
export function removalLine(row: StaffRemovalFields): string | null {
	if (row.state === "visible") {
		return null;
	}
	const verb = row.state === "removedByStaff" ? "Removed" : "Deleted";
	const who = row.removedBy ? ` by ${row.removedBy.name}` : "";
	const when = row.removedAt ? ` on ${formatUtcDateTime(row.removedAt)}` : "";
	return `${verb}${who}${when}`;
}

/** One labelled fact in a detail sheet. */
export function Fact({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="flex items-start justify-between gap-4 py-1.5">
			<dt className="shrink-0 text-muted-foreground">{label}</dt>
			<dd className="min-w-0 text-right">{children}</dd>
		</div>
	);
}

/** What a player wrote, exactly as typed: never rendered as Markdown or HTML. */
export function PlainText({ text }: { text: string }) {
	return (
		<div className="space-y-1.5">
			<p className="max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-tint p-3 text-[15px] leading-relaxed">
				{text || "No text."}
			</p>
			<p className="text-muted-foreground text-xs">
				Shown as typed. Formatting, images and links are not applied here.
			</p>
		</div>
	);
}

export function SiteLink({ href }: { href: string }) {
	return (
		<Link
			className="inline-flex w-fit items-center gap-1.5 font-medium text-brand-text underline-offset-4 hover:underline"
			href={href as Route}
			prefetch={false}
			rel="noopener"
			target="_blank"
		>
			Open on the site
			<ExternalLinkIcon aria-hidden className="size-3.5" />
		</Link>
	);
}

/**
 * Detail panel from the right (full width on a phone). The body scrolls;
 * `footer` stays at the bottom for the actions.
 */
export function DetailSheet({
	open,
	onOpenChange,
	title,
	description,
	children,
	footer,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
	description?: ReactNode;
	children: ReactNode;
	footer?: ReactNode;
}) {
	return (
		<Sheet onOpenChange={onOpenChange} open={open}>
			<SheetContent
				className="w-[calc(100%-2*var(--sheet-gap))] gap-0 data-[side=right]:w-[calc(100%-2*var(--sheet-gap))] data-[side=right]:sm:max-w-lg"
				side="right"
			>
				<SheetHeader className="pr-12">
					<SheetTitle className="font-display font-extrabold text-xl">
						{title}
					</SheetTitle>
					{description ? (
						<SheetDescription>{description}</SheetDescription>
					) : null}
				</SheetHeader>
				<div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4">
					{children}
				</div>
				{footer ? (
					<div className="flex flex-wrap items-center gap-2 bg-tint p-4">
						{footer}
					</div>
				) : null}
			</SheetContent>
		</Sheet>
	);
}

/** Layout only, never shown: an author's name while it loads. */
const SAMPLE_AUTHOR: StaffPersonRef = { id: "", name: "Player name" };

/** Removable "Author: name" chip for a list narrowed to one player. */
export function AuthorFilterChip({
	person,
	loading,
	onClear,
}: {
	person: StaffPersonRef | null;
	loading: boolean;
	onClear: () => void;
}) {
	let author: StaffPersonRef | null = person;
	if (!(person || loading)) {
		author = { id: "", name: "Unknown player" };
	}
	return (
		<span className="inline-flex h-9 max-w-full items-center gap-1 rounded-full bg-brand/15 pr-1 pl-3.5 font-medium text-brand-text text-sm">
			<SkeletonOf
				className="min-w-0"
				data={author}
				label="Loading the author"
				sample={SAMPLE_AUTHOR}
			>
				{({ name }) => <span className="block truncate">Author: {name}</span>}
			</SkeletonOf>
			<button
				aria-label="Show all authors"
				className="flex size-7 shrink-0 items-center justify-center rounded-full outline-none hover:bg-brand/20 focus-visible:ring-2 focus-visible:ring-ring"
				onClick={onClear}
				type="button"
			>
				<XIcon aria-hidden className="size-3.5" />
			</button>
		</span>
	);
}

/** A quiet line that says why there is no action to take. */
export function NoActionNote({ children }: { children: ReactNode }) {
	return <p className="text-muted-foreground text-sm">{children}</p>;
}
