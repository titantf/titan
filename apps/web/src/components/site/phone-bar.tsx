import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The phone's floating bar and its slots, shared by the site
 * (bottom-tabs.tsx) and the staff console (admin/admin-bottom-tabs.tsx), so
 * both look and move the same. Icons only: the link or button of a slot
 * carries its name in `aria-label`.
 */

/** A slot: the tap target is the whole slot, the shape is the pill inside it. */
export const PHONE_BAR_ITEM =
	"group relative flex h-14 min-w-0 flex-1 items-center justify-center outline-none";
export const PHONE_BAR_PILL =
	"flex h-11 w-full max-w-16 items-center justify-center rounded-full transition-[background-color,scale] duration-200 group-focus-visible:ring-2 group-focus-visible:ring-ring group-active:scale-90 group-data-nav-pending:bg-background";

/** The pill of a slot, lit on the open page; a dot can sit on its icon. */
export function PhoneBarFace({
	active = false,
	children,
}: {
	active?: boolean;
	children: ReactNode;
}) {
	return (
		<span className={cn(PHONE_BAR_PILL, active && "bg-background")}>
			<span className="relative">{children}</span>
		</span>
	);
}

export function PhoneBarIcon({
	active = false,
	icon: Icon,
}: {
	active?: boolean;
	icon: LucideIcon;
}) {
	return (
		<Icon
			aria-hidden="true"
			className={cn(
				"size-6",
				active ? "text-foreground" : "text-foreground/75"
			)}
			strokeWidth={active ? 2.4 : 1.8}
		/>
	);
}

/** The bar itself: a pill clear of the screen edge and the home indicator. */
export function PhoneBar({
	children,
	label,
}: {
	children: ReactNode;
	label: string;
}) {
	return (
		<nav
			aria-label={label}
			className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden"
			data-quiet-bar=""
		>
			{/* The nav colour from Settings paints this pill (src/navbar.css). */}
			<div
				className="pointer-events-auto relative flex h-14 w-full max-w-md items-center rounded-full bg-muted/55 px-1.5 shadow-[0_10px_30px_-8px_rgb(0_0_0/0.28)] backdrop-blur-xl backdrop-saturate-150 dark:shadow-[0_12px_32px_-6px_rgb(0_0_0/0.7)]"
				data-navbar-surface="bar"
			>
				{children}
				{/* Fills while the next page loads (nav-progress.css). */}
				<span aria-hidden="true" className="nav-progress" />
			</div>
		</nav>
	);
}
