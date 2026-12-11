import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/**
 * A state of a market block said in words: empty, signed out, could not
 * load. A filled surface with a title, one or two sentences and what to do
 * next. No frame around it.
 */
export function MarketNotice({
	title,
	children,
	action,
	alert = false,
	className,
}: {
	title: string;
	children?: ReactNode;
	/** Buttons or links under the text. */
	action?: ReactNode;
	/** The notice reports a failure that just happened. */
	alert?: boolean;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"bg-card flex flex-col items-center gap-2 rounded-2xl px-6 py-10 text-center",
				className
			)}
			role={alert ? "alert" : undefined}
		>
			<p className="font-display text-xl leading-tight font-extrabold uppercase">
				{title}
			</p>
			{children ? (
				<div className="text-muted-foreground max-w-prose text-sm">
					{children}
				</div>
			) : null}
			{action ? (
				<div className="flex flex-wrap items-center justify-center gap-2 pt-2">
					{action}
				</div>
			) : null}
		</div>
	);
}

/** The reason of a failed read, as the API said it. */
export function errorText(error: unknown): string {
	return error instanceof Error && error.message
		? error.message
		: "Please try again.";
}
