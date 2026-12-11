"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import {
	AtSignIcon,
	MessageCircleIcon,
	MessagesSquareIcon,
	NewspaperIcon,
	ReplyIcon,
} from "lucide-react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { smallAvatar } from "@/lib/avatar";
import type { Severity } from "./moderation-logic";
import { REASON_LABEL, REASON_SEVERITY } from "./moderation-logic";
import type { ModKind, ModPerson, ReportReason } from "./types";

const KIND_ICON: Record<ModKind, typeof NewspaperIcon> = {
	comment: MessageCircleIcon,
	forum_reply: ReplyIcon,
	forum_thread: MessagesSquareIcon,
	post: NewspaperIcon,
	profile_comment: AtSignIcon,
};

export function KindIcon({
	kind,
	className,
}: {
	kind: ModKind;
	className?: string;
}) {
	const Icon = KIND_ICON[kind];
	return <Icon aria-hidden="true" className={cn("size-4", className)} />;
}

/** Severity colours: rose for harm, amber for rule breaks, slate for the rest. */
export const SEVERITY_CLASS: Record<Severity, string> = {
	high: "bg-rose-500/12 text-rose-700 ring-rose-500/25 dark:text-rose-300",
	low: "bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-300",
	medium:
		"bg-amber-500/14 text-amber-800 ring-amber-500/30 dark:text-amber-200",
};

export const SEVERITY_RAIL: Record<Severity, string> = {
	high: "bg-rose-500",
	low: "bg-slate-400 dark:bg-slate-500",
	medium: "bg-amber-500",
};

export function ReasonChip({
	reason,
	count,
	className,
}: {
	reason: ReportReason;
	count?: number;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
				SEVERITY_CLASS[REASON_SEVERITY[reason]],
				className
			)}
		>
			{REASON_LABEL[reason]}
			{count && count > 1 ? (
				<span className="tabular-nums opacity-80">×{count}</span>
			) : null}
		</span>
	);
}

export function PersonAvatar({
	person,
	className,
}: {
	person: ModPerson;
	className?: string;
}) {
	return (
		<Avatar className={cn("size-6", className)}>
			<AvatarImage alt="" src={smallAvatar(person.avatar)} />
			<ClassAvatarFallback seed={person.name} />
		</Avatar>
	);
}
