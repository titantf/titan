"use client";

import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { OptionSelect as PickSelect } from "@hype/ui/components/option-select";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { NewBadge } from "@/components/site/new-badge";

import type { Option } from "./options";

/** Takes all the room beside the control, which only grows on its own line. */
const TEXT_SIDE = "sm:grow-999 sm:basis-56";
/** The same with a picture (7rem) in front of the text. */
const PREVIEW_SIDE = "sm:grow-999 sm:basis-88";

/**
 * One settings line: label + description on the left, control on the right.
 * `id` lets the settings search jump to it, and gives a new setting its "New"
 * badge (contracts/src/new-badges/setting-rows.ts); `preview` is the small drawing of
 * what the setting does (setting-preview/setting-preview.tsx).
 *
 * The text keeps at least 14rem beside the control. Where both do not fit (a
 * slider on a tablet) the control goes on its own line and fills it.
 *
 * `inline`: a small control (a switch) stays at the right on a phone too.
 */
export function SettingRow({
	label,
	description,
	badge,
	children,
	className,
	id,
	inline = false,
	preview,
}: {
	label: ReactNode;
	description?: ReactNode;
	badge?: ReactNode;
	children: ReactNode;
	className?: string;
	id?: string;
	inline?: boolean;
	preview?: ReactNode;
}) {
	const text = (
		<div className={cn("min-w-0 space-y-0.5", !preview && TEXT_SIDE)}>
			<div className="flex items-center gap-2 font-medium text-sm">
				{label}
				{badge}
				<NewBadge anchor={id} />
			</div>
			{description ? (
				<p className="text-muted-foreground text-xs">{description}</p>
			) : null}
		</div>
	);
	return (
		<div
			className={cn(
				"flex scroll-mt-20 flex-col gap-2 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-2",
				inline && "flex-row items-center justify-between gap-3",
				className
			)}
			id={id}
		>
			{preview ? (
				<div
					className={cn(
						"flex min-w-0 items-center gap-3 sm:gap-4",
						inline ? TEXT_SIDE : PREVIEW_SIDE
					)}
				>
					{preview}
					{text}
				</div>
			) : (
				text
			)}
			<div className="flex max-w-full shrink-0 items-center gap-2 sm:grow">
				{children}
			</div>
		</div>
	);
}

export function OptionSelect({
	value,
	options,
	onChange,
	disabled,
	className,
	"aria-label": ariaLabel,
}: {
	value: number | string;
	options: Option[];
	onChange: (value: number | string) => void;
	disabled?: boolean;
	className?: string;
	"aria-label"?: string;
}) {
	// A menu on a computer, a bottom drawer on a phone (#631).
	return (
		<PickSelect
			aria-label={ariaLabel}
			className={cn("h-7 min-w-40", className)}
			disabled={disabled}
			onValueChange={(next) => {
				const match = options.find((o) => String(o.value) === next);
				if (match) {
					onChange(match.value);
				}
			}}
			options={options.map((o) => ({
				disabled: o.disabled,
				label: o.label,
				note: o.note,
				value: String(o.value),
			}))}
			value={String(value)}
		/>
	);
}

export function SettingsCard({
	title,
	description,
	children,
	id,
	action,
}: {
	title: ReactNode;
	description?: ReactNode;
	children: ReactNode;
	id?: string;
	action?: ReactNode;
}) {
	return (
		<Card className="scroll-mt-20" id={id} size="sm">
			<CardHeader>
				<div className="flex items-start justify-between gap-3">
					<div className="space-y-1">
						<CardTitle>
							<h2>
								{title}
								<NewBadge anchor={id} className="ml-2 align-middle" />
							</h2>
						</CardTitle>
						{description ? (
							<CardDescription>{description}</CardDescription>
						) : null}
					</div>
					{action}
				</div>
			</CardHeader>
			<CardContent className="divide-y">{children}</CardContent>
		</Card>
	);
}

export function SettingsSkeleton({ rows = 4 }: { rows?: number }) {
	return (
		<div className="space-y-3">
			{Array.from({ length: rows }, (_, i) => `skeleton-${i}`).map((key) => (
				<Skeleton className="h-24 w-full" key={key} />
			))}
		</div>
	);
}
