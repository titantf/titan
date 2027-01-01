import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { failureText } from "@/components/site/query-state";
import type { Translate } from "@/i18n/translate";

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
				"flex flex-col items-center gap-2 rounded-2xl bg-card px-6 py-10 text-center",
				className
			)}
			role={alert ? "alert" : undefined}
		>
			<p className="font-display font-extrabold text-xl uppercase leading-tight">
				{title}
			</p>
			{children ? (
				<div className="max-w-prose text-muted-foreground text-sm">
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

/** The reason of a failed read, never a bare "Internal Server Error". */
export function errorText(error: unknown, t: Translate): string {
	return t(failureText(error));
}
