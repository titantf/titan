import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import type * as React from "react";

/**
 * Styled native `<select>` (keyboard/mobile friendly, no portal; matches the
 * Input primitive). `className` applies to the `<select>`. Use the portal
 * `Select` for rich option content.
 */
function NativeSelect({
	className,
	children,
	...props
}: React.ComponentProps<"select">) {
	return (
		<div className="relative" data-slot="native-select-wrapper">
			<select
				className={cn(
					"h-8 w-full min-w-0 appearance-none rounded-lg border border-transparent bg-input py-1 pr-8 pl-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
					className
				)}
				data-slot="native-select"
				{...props}
			>
				{children}
			</select>
			<ChevronDownIcon className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
		</div>
	);
}

export { NativeSelect };
