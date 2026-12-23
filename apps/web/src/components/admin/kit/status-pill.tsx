import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/**
 * Meaning of a status in one colour family. The word always carries the
 * meaning too, so nothing depends on colour alone.
 */
export type Tone = "neutral" | "good" | "wait" | "bad" | "accent";

/*
 * On light, `good` and `wait` sit on their own opaque tint of the page colour:
 * a see-through one on a card, or on a hovered row, takes the text under
 * 4.5:1 (#1500). Like this it is 4.6:1 on every surface.
 */
const TONE: Record<Tone, string> = {
	accent: "bg-brand/18 text-brand-text",
	bad: "bg-destructive/14 text-destructive",
	good: "bg-[color-mix(in_srgb,var(--success)_14%,var(--background))] text-success dark:bg-success/14",
	neutral: "bg-tint text-muted-foreground",
	wait: "bg-[color-mix(in_srgb,var(--warning)_12%,var(--background))] text-warning dark:bg-warning/16",
};

const DOT: Record<Tone, string> = {
	accent: "bg-brand-text",
	bad: "bg-destructive",
	good: "bg-success",
	neutral: "bg-muted-foreground",
	wait: "bg-warning",
};

export function StatusPill({
	tone = "neutral",
	children,
	dot = false,
	className,
}: {
	tone?: Tone;
	children: ReactNode;
	dot?: boolean;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-6 w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-medium text-xs",
				TONE[tone],
				className
			)}
		>
			{dot ? (
				<span aria-hidden className={cn("size-1.5 rounded-full", DOT[tone])} />
			) : null}
			{children}
		</span>
	);
}

const ROLE_TONE: Record<string, Tone> = {
	admin: "accent",
	mod: "good",
	root: "wait",
};

const ROLE_LABEL: Record<string, string> = {
	admin: "Admin",
	mod: "Moderator",
	root: "Owner",
	user: "Player",
};

/** Site role as a pill ("Moderator", "Admin", "Owner"); plain text for players. */
export function RolePill({ role }: { role: string }) {
	const label = ROLE_LABEL[role] ?? role;
	if (role === "user") {
		return <span className="text-muted-foreground text-sm">{label}</span>;
	}
	return <StatusPill tone={ROLE_TONE[role] ?? "neutral"}>{label}</StatusPill>;
}
