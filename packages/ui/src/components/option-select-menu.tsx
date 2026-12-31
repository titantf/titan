"use client";

// The list of OptionSelect on a computer or tablet: a chunk of its own, loaded
// when somebody reaches for the button. It takes the button's place, so it
// takes the focus first and opens after: closing the list then brings the
// focus back to it, as with any other select.
import { OptionSign } from "@hype/ui/components/option-row";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { cn } from "cn";
import { useLayoutEffect, useRef, useState } from "react";

import type { PickButtonProps } from "./option-select";

/**
 * The menu treats an empty value as "nothing picked", but "" is a real option
 * here ("All currencies"), so it gets every value behind a mark.
 */
const MARK = "=";

export function OptionSelectMenu<T extends string>({
	className,
	disabled,
	empty,
	face,
	groups,
	id,
	onPick,
	required,
	value,
	...trigger
}: PickButtonProps<T>) {
	const button = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	useLayoutEffect(() => {
		button.current?.focus({ preventScroll: true });
		setOpen(true);
	}, []);
	return (
		<Select
			disabled={disabled}
			onOpenChange={setOpen}
			onValueChange={(next: string | null) => {
				if (next !== null) {
					onPick(next.slice(MARK.length) as T);
				}
			}}
			open={open}
			value={empty ? null : MARK + value}
		>
			<SelectTrigger
				{...trigger}
				aria-required={required || undefined}
				className={cn("w-full", className)}
				id={id}
				ref={button}
			>
				<SelectValue className="min-w-0">{face}</SelectValue>
			</SelectTrigger>
			<SelectContent
				align="start"
				alignItemWithTrigger={false}
				aria-label={trigger["aria-label"]}
				aria-labelledby={
					trigger["aria-labelledby"] ?? (trigger["aria-label"] ? undefined : id)
				}
				className="max-h-[min(var(--available-height),22rem)] w-auto min-w-(--anchor-width) max-w-[min(var(--available-width),28rem)]"
			>
				{groups.map((group) => (
					<SelectGroup key={group.label ?? group.options[0]?.value}>
						{group.label === null ? null : (
							<SelectLabel>{group.label}</SelectLabel>
						)}
						{group.options.map((option) => (
							<SelectItem
								disabled={option.disabled}
								key={option.value}
								title={option.title ?? undefined}
								value={MARK + option.value}
							>
								{option.icon ?? <OptionSign mark={option.mark} />}
								<span className="self-center whitespace-normal">
									{option.label}
								</span>
								{option.note ? (
									<span className="self-center text-xs">{option.note}</span>
								) : null}
							</SelectItem>
						))}
					</SelectGroup>
				))}
			</SelectContent>
		</Select>
	);
}
