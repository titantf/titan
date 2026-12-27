"use client";

import type { ServerLogStatus } from "@hype/contracts/admin";
import { Badge } from "@hype/ui/components/badge";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { ApiError } from "@/lib/api-client";
import { formatViewerDateTime } from "@/lib/utc";
import { StaffTime } from "./kit/staff-time";

const STATUS: Record<
	ServerLogStatus,
	{
		label: string;
		variant: "default" | "secondary" | "outline" | "destructive";
	}
> = {
	accepted: { label: "Accepted", variant: "secondary" },
	none: { label: "None", variant: "outline" },
	not_accepted: { label: "Not accepted", variant: "destructive" },
	optional: { label: "Optional", variant: "outline" },
	rejected: { label: "Rejected", variant: "destructive" },
	required: { label: "Required", variant: "default" },
	submitted: { label: "Submitted", variant: "secondary" },
};

export function LogStatusBadge({ status }: { status: ServerLogStatus }) {
	const s = STATUS[status] ?? STATUS.none;
	return <Badge variant={s.variant}>{s.label}</Badge>;
}

const ROLE_LABELS: Record<string, string> = {
	admin: "Admin",
	mod: "Moderator",
	root: "Owner",
};

export function RoleBadge({ role }: { role: string }) {
	if (role === "user") {
		return <span className="text-muted-foreground text-xs">Player</span>;
	}
	return (
		<Badge variant={role === "root" ? "default" : "secondary"}>
			{ROLE_LABELS[role] ?? role}
		</Badge>
	);
}

/**
 * Date and time on the viewer's clock with "x ago" underneath (UTC is in the
 * tooltip). Same as the kit's `StaffTime`.
 */
export function When({ date }: { date: string | null | undefined }) {
	return <StaffTime className="text-xs" date={date} empty="Never" />;
}

/** "1 Dec 2026, 11:41 SGT" on the viewer's clock; "None" when empty. */
export const formatDate = (date: string | null | undefined) =>
	formatViewerDateTime(date) || "None";

export function StatCard({
	label,
	value,
	hint,
}: {
	label: string;
	value: ReactNode;
	hint?: ReactNode;
}) {
	return (
		<div className="rounded-xl bg-card p-4">
			<div className="text-muted-foreground text-xs">{label}</div>
			<div className="mt-1 font-display font-extrabold text-3xl tabular-nums leading-none">
				{value}
			</div>
			{hint ? (
				<div className="mt-1 text-muted-foreground text-xs">{hint}</div>
			) : null}
		</div>
	);
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
	const ids = Array.from({ length: rows }, (_, i) => `skeleton-${i}`);
	return (
		<div className="space-y-2">
			{ids.map((id) => (
				<Skeleton className="h-9 w-full" key={id} />
			))}
		</div>
	);
}

/** Human message for a failed mutation. */
export const errorMessage = (error: unknown) =>
	error instanceof ApiError || error instanceof Error
		? error.message
		: "Something went wrong";

export function Section({
	title,
	description,
	actions,
	children,
	className,
}: {
	title: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section className={cn("space-y-3", className)}>
			<div className="flex flex-wrap items-end justify-between gap-2">
				<div>
					<h2 className="font-medium text-sm">{title}</h2>
					{description ? (
						<p className="text-muted-foreground text-xs">{description}</p>
					) : null}
				</div>
				{actions}
			</div>
			{children}
		</section>
	);
}
