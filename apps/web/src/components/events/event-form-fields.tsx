"use client";

import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { InfoIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { DateField } from "@/components/core/date-field";

// The building blocks of the event form's layout: numbered sections, labelled
// fields, switches with a note, and the date-time input with a Now button.

/** Tells players that staff look at their event first. */
export function ReviewNotice() {
	return (
		<Alert>
			<InfoIcon />
			<AlertDescription>
				Events created by players must go through a review process by the
				moderation team before they appear to the public in the calendar.
			</AlertDescription>
		</Alert>
	);
}

/** A numbered step of the form; its fields sit in a two-column grid. */
export function Section({
	step,
	title,
	hint,
	children,
}: {
	step: number;
	title: string;
	hint?: string;
	children: ReactNode;
}) {
	return (
		<section className="rounded-lg bg-tint">
			<h2 className="flex items-center gap-2 border-b px-4 py-2.5 font-medium text-sm">
				<span className="flex size-5 items-center justify-center rounded-full bg-foreground font-mono text-[11px] text-background">
					{step}
				</span>
				{title}
				{hint ? (
					<span className="font-normal text-muted-foreground text-xs">
						{hint}
					</span>
				) : null}
			</h2>
			<div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
				{children}
			</div>
		</section>
	);
}

export function FieldBox({
	label,
	htmlFor,
	note,
	wide,
	error,
	children,
}: {
	label: string;
	htmlFor?: string;
	note?: string;
	/** Spans both columns of the section. */
	wide?: boolean;
	/** Inline validation message (`useFormErrors().error(id)`). */
	error?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className={wide ? "space-y-1.5 md:col-span-2" : "space-y-1.5"}>
			<Label htmlFor={htmlFor}>{label}</Label>
			{children}
			{error}
			{note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
		</div>
	);
}

/** A switch with its label and a one-line note under the label. */
export function SwitchField({
	id,
	label,
	note,
	checked,
	onCheckedChange,
}: {
	id: string;
	label: string;
	note: string;
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
}) {
	return (
		<div className="flex items-start gap-3">
			<Switch checked={checked} id={id} onCheckedChange={onCheckedChange} />
			<div className="space-y-0.5">
				<Label htmlFor={id}>{label}</Label>
				<p className="text-muted-foreground text-xs">{note}</p>
			</div>
		</div>
	);
}

/**
 * A required `datetime-local` input with a Now button that fills in the
 * current minute. `disabled` locks both.
 */
export function DateTimeField({
	label,
	error,
	disabled,
	note,
	onNow,
	...input
}: Omit<ComponentProps<typeof DateField>, "kind"> & {
	id: string;
	label: string;
	error?: ReactNode;
	/** One line under the field (e.g. the time zone). */
	note?: string;
	onNow: () => void;
}) {
	return (
		<FieldBox error={error} htmlFor={input.id} label={label} note={note}>
			<div className="flex gap-2">
				<DateField disabled={disabled} kind="datetime" required {...input} />
				<Button
					disabled={disabled}
					onClick={onNow}
					type="button"
					variant="outline"
				>
					Now
				</Button>
			</div>
		</FieldBox>
	);
}
