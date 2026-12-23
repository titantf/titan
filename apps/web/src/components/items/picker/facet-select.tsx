"use client";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { formatNumber } from "@/lib/format";

import type { Facet } from "./model";

// The filter controls of every list of items: the item picker (#937) and the
// inventory (#1547) use these same ones.

const ANY = "any";

/** One of the values the items have, each with how many items have it. */
export function FacetSelect({
	label,
	anyLabel,
	facets,
	value,
	onChange,
	display = (v) => v,
}: {
	/** The name players read for a stored value (item types were renamed). */
	display?: (value: string) => string;
	label: string;
	anyLabel: string;
	facets: readonly Facet[];
	value: string;
	onChange: (value: string) => void;
}) {
	return (
		<Select
			onValueChange={(v) => onChange(!v || v === ANY ? "" : String(v))}
			value={value || ANY}
		>
			<SelectTrigger aria-label={label} className="w-full min-w-0">
				<SelectValue>
					{(v: string) => (v === ANY ? anyLabel : display(v))}
				</SelectValue>
			</SelectTrigger>
			<SelectContent>
				<SelectItem value={ANY}>{anyLabel}</SelectItem>
				{facets.map((f) => (
					<SelectItem key={f.value} value={f.value}>
						{display(f.value)}
						<span className="ml-auto pl-3 text-muted-foreground tabular-nums">
							{formatNumber(f.count)}
						</span>
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

/** A filter, with its name above it in the phone drawer. */
export function FilterField({
	children,
	label,
	show,
}: {
	children: ReactNode;
	label: string;
	show: boolean;
}) {
	if (!show) {
		return children;
	}
	return (
		<div className="flex flex-col gap-1.5">
			<span className="font-medium text-muted-foreground text-xs">{label}</span>
			{children}
		</div>
	);
}

/** A filter that is on or off ("Tradable only"). */
export function FilterPill({
	children,
	className,
	on,
	onChange,
}: {
	children: ReactNode;
	className?: string;
	on: boolean;
	onChange: (on: boolean) => void;
}) {
	return (
		<button
			aria-pressed={on}
			className={cn(
				"rounded-full px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
				on
					? "bg-brand text-brand-foreground"
					: "bg-tint text-foreground hover:bg-tint/70",
				className
			)}
			onClick={() => onChange(!on)}
			type="button"
		>
			{children}
		</button>
	);
}
