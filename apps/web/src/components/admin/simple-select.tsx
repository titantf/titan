"use client";

import { type OptionMark, OptionSign } from "@hype/ui/components/option-row";

import { OnDemandSelect } from "@/components/core/on-demand-select";

export interface SelectOption<T extends string> {
	label: string;
	/** Before the label, here and on the button: the dot of a rarity. */
	mark?: OptionMark | undefined;
	value: T;
}

/** A select for flat option lists; its list loads when it is first opened. */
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
	const picked = options.find((option) => option.value === value);
	// Without a dot the button shows the label by itself.
	const face = picked?.mark ? (
		<>
			<OptionSign mark={picked.mark} />
			<span className="truncate">{picked.label}</span>
		</>
	) : null;
	return (
		<OnDemandSelect
			aria-label={ariaLabel}
			className={className}
			face={face ?? picked?.label ?? value}
			id={id}
			onChange={(next) => onChange(next as T)}
			rows={options.map((o) => ({
				content: (
					<>
						<OptionSign mark={o.mark} />
						{o.label}
					</>
				),
				label: o.label,
				value: o.value,
			}))}
			size={size}
			value={value}
		/>
	);
}
