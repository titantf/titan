"use client";

import { cn } from "@hype/ui/lib/utils";
import { SnowflakeIcon } from "lucide-react";

import { useSeason, useSnowSetting } from "@/hooks/use-seasonal-theme";

/** A small text switch for a page footer, for visitors who are not signed in. */
export function SnowFooterToggle({ className }: { className?: string }) {
	const season = useSeason();
	const [enabled, setEnabled] = useSnowSetting();
	if (season !== "christmas") {
		return null;
	}
	return (
		<button
			aria-pressed={enabled}
			className={cn(
				"inline-flex items-center gap-1.5 rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring",
				className
			)}
			onClick={() => setEnabled(!enabled)}
			type="button"
		>
			<SnowflakeIcon aria-hidden="true" className="size-3.5" />
			Snow
			<span aria-hidden="true">{enabled ? "on" : "off"}</span>
		</button>
	);
}
