"use client";

import type { BirthdayWrap } from "@hype/contracts/birthday-gifts";
import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

import { GiftWrapArt } from "./gift-wrap-art";
import { BIRTHDAY_WRAP_CHOICES } from "./wraps";

/** A paper as a small wrapped present (the Designer's art). Decoration only. */
export function WrapSwatch({
	wrap,
	className,
}: {
	wrap: BirthdayWrap;
	className?: string;
}) {
	return (
		<GiftWrapArt className={className} size={48} state="wrapped" wrap={wrap} />
	);
}

/** The wrapping paper of a gift: one radio per paper, with its name. */
export function WrapPicker({
	value,
	onChange,
	disabled = false,
}: {
	value: BirthdayWrap;
	onChange: (wrap: BirthdayWrap) => void;
	disabled?: boolean;
}) {
	const name = useId();
	return (
		<fieldset disabled={disabled}>
			<legend className="mb-2 font-semibold text-sm">Wrapping paper</legend>
			{/* Four in a row on a phone too: the tiles share the width there. */}
			<div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap">
				{BIRTHDAY_WRAP_CHOICES.map(({ wrap, label }) => (
					<label
						className={cn(
							"flex min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-xl p-2 text-center text-xs transition-colors has-disabled:cursor-not-allowed has-disabled:opacity-60 has-focus-visible:ring-2 has-focus-visible:ring-ring sm:w-24",
							value === wrap
								? "bg-brand/15 font-semibold ring-2 ring-brand-text"
								: "bg-tint hover:bg-muted"
						)}
						key={wrap}
					>
						<input
							checked={value === wrap}
							className="sr-only"
							name={name}
							onChange={() => onChange(wrap)}
							type="radio"
							value={wrap}
						/>
						<WrapSwatch wrap={wrap} />
						{label}
					</label>
				))}
			</div>
		</fieldset>
	);
}
