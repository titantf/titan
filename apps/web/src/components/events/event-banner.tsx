import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { preload } from "react-dom";

import { bannerStyle } from "./utils";

/** Banner image (https only, validated server-side) or a monochrome gradient. */
export function EventBanner({
	event,
	className,
	children,
	priority = false,
}: {
	event: { banner: string; id: string };
	className?: string;
	children?: ReactNode;
	/**
	 * Hero / LCP banner: preload it (a CSS background is invisible to the
	 * browser's preload scanner).
	 */
	priority?: boolean;
}) {
	if (priority && event.banner) {
		preload(event.banner, { as: "image", fetchPriority: "high" });
	}
	const style = event.banner
		? {
				backgroundImage: `url("${encodeURI(event.banner).replaceAll('"', "%22")}")`,
			}
		: bannerStyle(event);
	return (
		<div
			className={cn(
				"bg-muted relative overflow-hidden bg-cover bg-center",
				className
			)}
			style={style}
		>
			{children}
		</div>
	);
}

export function LiveBadge({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-white uppercase",
				className
			)}
		>
			<span className="relative flex size-1.5">
				<span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75 motion-reduce:hidden" />
				<span className="relative inline-flex size-1.5 rounded-full bg-white" />
			</span>
			Live
		</span>
	);
}
