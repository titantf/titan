import type { ReactNode } from "react";

/**
 * A titled block next to the sheet: heading row, then the content. The same
 * shape as the market item page's panels (design/marketplace); when both are
 * on main, keep one.
 */
export function Panel({
	id,
	title,
	aside,
	action,
	children,
}: {
	id: string;
	title: string;
	/** Short count or note next to the title. */
	aside?: ReactNode;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section
			aria-labelledby={`${id}-title`}
			className="overflow-hidden rounded-2xl bg-card"
			id={id}
		>
			<div className="flex min-h-12 items-center justify-between gap-3 bg-tint px-4 py-2">
				<div className="flex min-w-0 items-baseline gap-2">
					<h2 className="shrink-0 font-semibold text-sm" id={`${id}-title`}>
						{title}
					</h2>
					{aside ? (
						<span className="truncate text-muted-foreground text-xs">
							{aside}
						</span>
					) : null}
				</div>
				{action}
			</div>
			{children}
		</section>
	);
}
