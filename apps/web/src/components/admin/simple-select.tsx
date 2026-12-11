"use client";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";

export interface SelectOption<T extends string> {
	label: string;
	value: T;
}

/** Thin wrapper over the Base UI select for flat option lists. */
export function SimpleSelect<T extends string>({
	value,
	onChange,
	options,
	className,
	size = "default",
	id,
	"aria-label": ariaLabel,
}: {
	value: T;
	onChange: (value: T) => void;
	options: readonly SelectOption<T>[];
	className?: string;
	size?: "sm" | "default";
	id?: string;
	"aria-label"?: string;
}) {
	return (
		<Select
			items={options.map((o) => ({ label: o.label, value: o.value }))}
			onValueChange={(v) => {
				if (v !== null) {
					onChange(v as T);
				}
			}}
			value={value}
		>
			<SelectTrigger
				aria-label={ariaLabel}
				className={className}
				id={id}
				size={size}
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{options.map((o) => (
					<SelectItem key={o.value} value={o.value}>
						{o.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
