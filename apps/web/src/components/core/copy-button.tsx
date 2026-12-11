"use client";

import { Button } from "@hype/ui/components/button";
import { toast } from "@/lib/toast";

import { CopyCheckIcon, useCopied } from "./micro/copy-check-icon";

/** An icon button that copies `value`; its icon turns into a tick. */
export function CopyButton({
	className,
	value,
	label = "Copy",
	size = "icon-sm",
	variant = "ghost",
}: {
	className?: string;
	value: string;
	label?: string;
	size?: "icon" | "icon-sm" | "icon-xs";
	variant?: "ghost" | "outline";
}) {
	const { copied, copy } = useCopied();
	return (
		<Button
			aria-label={copied ? "Copied" : label}
			className={className}
			onClick={async () => {
				if (await copy(value)) {
					toast.success("Copied to clipboard");
				} else {
					toast.error("Could not copy");
				}
			}}
			size={size}
			type="button"
			variant={variant}
		>
			<CopyCheckIcon copied={copied} />
		</Button>
	);
}
