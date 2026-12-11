import { cn } from "@hype/ui/lib/utils";
import { InfoIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ROUTES_NOT_LIVE } from "./map-admin-logic";

/** One part of the map editor: a filled block with a small heading. */
export function Panel({
	actions,
	children,
	className,
	id,
	title,
}: {
	actions?: ReactNode;
	children: ReactNode;
	className?: string;
	id: string;
	title: string;
}) {
	return (
		<section
			aria-labelledby={id}
			className={cn("bg-tint space-y-3 rounded-xl p-4", className)}
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h3 className="text-sm font-semibold" id={id}>
					{title}
				</h3>
				{actions}
			</div>
			{children}
		</section>
	);
}

/** The plain note a panel shows while the API has no map database routes. */
export function NotLiveNote({ children }: { children?: ReactNode }) {
	return (
		<div
			className="bg-tint flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm"
			role="status"
		>
			<InfoIcon
				aria-hidden
				className="text-muted-foreground mt-0.5 size-4 shrink-0"
			/>
			<div className="space-y-0.5">
				<p className="font-medium">{ROUTES_NOT_LIVE}</p>
				{children ? <p className="text-muted-foreground">{children}</p> : null}
			</div>
		</div>
	);
}

/** A quiet empty line inside a panel. */
export function QuietEmpty({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<p
			className={cn(
				"bg-tint text-muted-foreground rounded-lg px-3 py-4 text-center text-sm",
				className
			)}
		>
			{children}
		</p>
	);
}
