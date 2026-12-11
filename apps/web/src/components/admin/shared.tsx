"use client";

import type { ServerLogStatus } from "@hype/contracts/admin";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { ApiError } from "@/lib/api-client";
import { smallAvatar } from "@/lib/avatar";
import { formatUtcDateTime } from "@/lib/utc";
import { StaffTime } from "./kit/staff-time";

const STATUS: Record<
	ServerLogStatus,
	{
		label: string;
		variant: "default" | "secondary" | "outline" | "destructive";
	}
> = {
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

export function UserAvatar({
	name,
	src,
	className,
}: {
	name: string;
	src?: string | null;
	className?: string;
}) {
	return (
		<Avatar className={cn("size-6", className)}>
			<AvatarImage alt="" src={smallAvatar(src)} />
			<ClassAvatarFallback seed={name} />
		</Avatar>
	);
}

/**
 * UTC date and time with "x ago" underneath (the staff console's one clock;
 * the viewer's own time is in the tooltip). Same as the kit's `StaffTime`.
 */
export function When({ date }: { date: string | null | undefined }) {
	return <StaffTime className="text-xs" date={date} empty="Never" />;
}

/** "1 Dec 2026, 03:41 UTC"; "None" when empty. */
export const formatDate = (date: string | null | undefined) =>
	formatUtcDateTime(date) || "None";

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
		<div className="bg-card rounded-xl p-4">
			<div className="text-muted-foreground text-xs">{label}</div>
			<div className="font-display mt-1 text-3xl leading-none font-extrabold tabular-nums">
				{value}
			</div>
			{hint ? (
				<div className="text-muted-foreground mt-1 text-xs">{hint}</div>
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
					<h2 className="text-sm font-medium">{title}</h2>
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
