"use client";

// The real select behind OnDemandSelect: a chunk of its own, loaded when a
// player reaches for the button. It takes the button's place, so it takes the
// focus first and opens after: closing the list then brings the focus back to
// it, as with any other select.
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { controlName } from "@hype/ui/lib/control-name";
import { useLayoutEffect, useRef, useState } from "react";

import type { OnDemandSelectProps } from "./on-demand-select";

export function SelectWithList({
	"aria-label": ariaLabel,
	className,
	face,
	id,
	onChange,
	rows,
	size = "default",
	touch,
	value,
}: OnDemandSelectProps & {
	/** Opened by a finger: the list does not lie over the button then. */
	touch: boolean;
}) {
	const trigger = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const [title, setTitle] = useState("");
	useLayoutEffect(() => {
		trigger.current?.focus({ preventScroll: true });
		setTitle(controlName(trigger.current));
		setOpen(true);
	}, []);
	return (
		<Select
			items={rows.map((row) => ({ label: row.label, value: row.value }))}
			onOpenChange={setOpen}
			onValueChange={(next) => {
				if (next !== null) {
					onChange(next);
				}
			}}
			open={open}
			value={value}
		>
			<SelectTrigger
				aria-label={ariaLabel}
				className={className}
				id={id}
				ref={trigger}
				size={size}
			>
				<SelectValue>{face}</SelectValue>
			</SelectTrigger>
			<SelectContent
				alignItemWithTrigger={!touch}
				aria-label={ariaLabel}
				phoneTitle={title}
			>
				{rows.map((row) => (
					<SelectItem key={row.value} value={row.value}>
						{row.content ?? row.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
