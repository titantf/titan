"use client";

import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";
import type * as React from "react";

import { useSteadyValue } from "../hooks/use-steady-value";

function Input({
	className,
	defaultValue,
	onChange,
	onWheel,
	ref,
	type,
	value,
	...props
}: React.ComponentProps<"input">) {
	// A typed value is never written back under the caret (#988).
	const steady = useSteadyValue<HTMLInputElement>({
		defaultValue,
		onChange,
		ref,
		type,
		value,
	});
	return (
		<InputPrimitive
			className={cn(
				"h-8 w-full min-w-0 rounded-lg border border-transparent bg-input px-2.5 py-1 text-base outline-none transition-colors file:inline-flex file:h-6 file:border-0 file:bg-transparent file:font-medium file:text-foreground file:text-sm placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 dark:disabled:bg-input/80",
				className
			)}
			data-slot="input"
			onWheel={(event) => {
				onWheel?.(event);
				// The wheel over a number box being typed in changes the number.
				// Out of the box first, it only scrolls the page.
				if (type === "number") {
					event.currentTarget.blur();
				}
			}}
			type={type}
			{...props}
			{...steady}
		/>
	);
}

export { Input };
