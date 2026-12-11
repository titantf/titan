"use client";

import type {
	StaffItemFieldGroup,
	StaffItemFieldKey,
} from "@hype/contracts/staff-item-registry";
import {
	STAFF_ITEM_FIELD_BY_KEY,
	STAFF_ITEM_GROUPS,
} from "@hype/contracts/staff-item-registry";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { LockIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";

/** Id of the input of a registry field (labels and error focus use it). */
export const fieldId = (field: StaffItemFieldKey) => `item-${field}`;

/** One group of the editor, titled from the field registry. */
export function EditorGroup({
	group,
	children,
	actions,
}: {
	group: StaffItemFieldGroup;
	children: ReactNode;
	actions?: ReactNode;
}) {
	const def = STAFF_ITEM_GROUPS.find((g) => g.id === group);
	return (
		<Panel aria-label={def?.title}>
			<PanelTitle actions={actions} hint={def?.hint} title={def?.title} />
			<div className="mt-4 grid gap-x-4 gap-y-5 sm:grid-cols-2">{children}</div>
		</Panel>
	);
}

/**
 * Label, input and help line of one registry field. `locked`: the viewer may
 * not change it; the input is disabled by the caller and the label says so.
 */
export function EditorField({
	field,
	children,
	locked = false,
	wide = false,
	help,
}: {
	field: StaffItemFieldKey;
	children: ReactNode;
	locked?: boolean;
	wide?: boolean;
	/** Replaces the registry's help line. */
	help?: ReactNode;
}) {
	const def = STAFF_ITEM_FIELD_BY_KEY[field];
	return (
		<Field className={cn(wide && "sm:col-span-2")}>
			<FieldLabel htmlFor={fieldId(field)}>
				{def.label}
				{locked ? (
					<>
						<LockIcon aria-hidden className="size-3 text-muted-foreground" />
						<span className="sr-only">(only the owner can change this)</span>
					</>
				) : null}
			</FieldLabel>
			{children}
			<FieldDescription>{help ?? def.help}</FieldDescription>
		</Field>
	);
}

/**
 * A number typed as text, so "12." and an empty box are possible while
 * typing. `scale`: the stored value is the typed one times this (100 for
 * dollars to cents, 0.01 for percent to a fraction).
 */
export function NumberBox({
	id,
	value,
	onChange,
	scale = 1,
	decimals = 0,
	max,
	disabled,
	className,
	suffix,
	"aria-label": ariaLabel,
}: {
	id?: string;
	value: number;
	onChange: (value: number) => void;
	scale?: number;
	decimals?: number;
	/** Largest stored value. */
	max?: number;
	disabled?: boolean;
	className?: string;
	suffix?: string;
	"aria-label"?: string;
}) {
	const shown = (stored: number) =>
		String(Math.round((stored / scale) * 10 ** decimals) / 10 ** decimals);
	const [text, setText] = useState(() => shown(value));
	const parse = (raw: string) => {
		const typed = Number(raw);
		if (raw.trim() === "" || !Number.isFinite(typed) || typed < 0) {
			return 0;
		}
		const stored =
			Math.round(typed * scale * 10 ** (decimals + 4)) / 10 ** (decimals + 4);
		const whole = scale >= 1 ? Math.round(stored) : stored;
		return max === undefined ? whole : Math.min(whole, max);
	};
	// The value changed from outside (reset, a revert): show it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only the stored value drives this
	useEffect(() => {
		if (parse(text) !== value) {
			setText(shown(value));
		}
	}, [value]);
	return (
		<div className={cn("flex items-center gap-2", className)}>
			<Input
				aria-label={ariaLabel}
				className="max-w-36 tabular-nums"
				disabled={disabled}
				id={id}
				inputMode={decimals > 0 ? "decimal" : "numeric"}
				onBlur={() => setText(shown(parse(text)))}
				onChange={(e) => {
					setText(e.target.value);
					onChange(parse(e.target.value));
				}}
				value={text}
			/>
			{suffix ? (
				<span className="text-muted-foreground text-sm">{suffix}</span>
			) : null}
		</div>
	);
}

/** A yes or no field as a switch with its label and help beside it. */
export function FlagRow({
	field,
	checked,
	onChange,
	locked = false,
}: {
	field: StaffItemFieldKey;
	checked: boolean;
	onChange: (checked: boolean) => void;
	locked?: boolean;
}) {
	const def = STAFF_ITEM_FIELD_BY_KEY[field];
	const id = fieldId(field);
	return (
		<div className="flex items-start justify-between gap-4 rounded-lg bg-tint p-3 sm:col-span-2">
			<div className="min-w-0">
				<label
					className="flex items-center gap-1.5 font-medium text-sm"
					htmlFor={id}
				>
					{def.label}
					{locked ? (
						<>
							<LockIcon aria-hidden className="size-3 text-muted-foreground" />
							<span className="sr-only">(only the owner can change this)</span>
						</>
					) : null}
				</label>
				<p className="text-muted-foreground text-sm">{def.help}</p>
			</div>
			<Switch
				aria-label={def.label}
				checked={checked}
				className="mt-0.5"
				disabled={locked}
				id={id}
				onCheckedChange={onChange}
			/>
		</div>
	);
}
