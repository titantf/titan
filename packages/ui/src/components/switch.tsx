"use client";

import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cn } from "cn";

function Switch({
	className,
	size = "default",
	...props
}: SwitchPrimitive.Root.Props & {
	size?: "sm" | "default";
}) {
	return (
		<SwitchPrimitive.Root
			className={cn(
				"peer group/switch relative inline-flex shrink-0 items-center rounded-full border-2 border-transparent outline-none transition-all after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:ring-3 focus-visible:ring-ring group-has-[:focus-visible]/field-label:ring-0 aria-invalid:ring-3 aria-invalid:ring-destructive/30 data-[size=default]:h-5 data-[size=sm]:h-4 data-[size=default]:w-11 data-[size=sm]:w-7 data-disabled:cursor-not-allowed data-checked:bg-primary data-unchecked:bg-foreground/45 data-disabled:opacity-50 dark:data-unchecked:bg-foreground/22 dark:aria-invalid:ring-destructive/50 pointer-coarse:after:inset-y-[min(0px,calc((100%-44px)/2))]",
				className
			)}
			data-size={size}
			data-slot="switch"
			{...props}
		>
			<SwitchPrimitive.Thumb
				className="motion-toggle-thumb pointer-events-none block rounded-full bg-background shadow-sm ring-0 group-data-[size=default]/switch:h-4 group-data-[size=sm]/switch:h-3 group-data-[size=default]/switch:w-6 group-data-[size=sm]/switch:w-4 data-checked:translate-x-[calc(100%-8px)] data-unchecked:translate-x-0 dark:data-checked:bg-primary-foreground dark:data-unchecked:bg-foreground"
				data-slot="switch-thumb"
			/>
		</SwitchPrimitive.Root>
	);
}

export { Switch };
