// The line every TF2 tool page carries: Valve's marks are Valve's, and
// titan.tf is a fan site, not Valve's.

import { cn } from "@hype/ui/lib/utils";

export function ValveNotice({ className }: { className?: string }) {
	return (
		<p className={cn("pt-8 text-muted-foreground text-xs", className)}>
			Team Fortress 2 and its items, models and art are trademarks or copyrights
			of Valve Corporation. titan.tf is a free fan site and is not affiliated
			with or endorsed by Valve.
		</p>
	);
}
