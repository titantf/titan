"use client";

import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { arcadeParent } from "./arcade-parent";
import "./arcade-back.css";

/**
 * Over a full-bleed game (a sibling marked `data-page-flush`, like the farm)
 * the row floats in the scene's top left corner, clear of the safe areas; on
 * every other page it is the first row above the page title.
 */
const FLOAT =
	"[&:has(+[data-page-flush])]:pointer-events-none [&:has(+[data-page-flush])]:absolute [&:has(+[data-page-flush])]:top-[max(0.75rem,env(safe-area-inset-top))] [&:has(+[data-page-flush])]:left-[max(0.75rem,env(safe-area-inset-left))] [&:has(+[data-page-flush])]:z-30 [&:has(+[data-page-flush])]:w-auto [&:has(+[data-page-flush])]:p-0 md:[&:has(+[data-page-flush])]:top-1 md:[&:has(+[data-page-flush])]:left-4";

const LINK =
	"min-h-11 max-w-full rounded-full pr-4 pl-3 font-semibold md:min-h-9 [&_svg:not([class*='size-'])]:size-4.5";

/**
 * "Back to <parent>": a real link one level up the arcade route (a game's
 * history goes to the game, a game to the Arcade). The arcade layout renders
 * it once for every page under /arcade; `href` and `label` override the
 * route's parent for a page that needs another target.
 */
export function ArcadeBack({
	className,
	href,
	label,
}: {
	className?: string;
	href?: string;
	label?: string;
}) {
	const pathname = usePathname();
	const parent = href && label ? { href, label } : arcadeParent(pathname);
	if (!parent) {
		return null;
	}
	return (
		<div
			className={cn(
				"mx-auto w-full max-w-6xl px-4 pb-4 md:px-6",
				FLOAT,
				className
			)}
			data-arcade-back=""
		>
			<Link
				className={cn(
					buttonVariants({ size: "lg", variant: "outline" }),
					LINK,
					"pointer-events-auto [[data-arcade-back]:has(+[data-page-flush])_&]:bg-background/90 [[data-arcade-back]:has(+[data-page-flush])_&]:shadow-sm md:[[data-arcade-back]:has(+[data-page-flush])_&]:min-h-8"
				)}
				href={parent.href as Route}
			>
				<ArrowLeftIcon aria-hidden="true" />
				<span className="truncate">Back to {parent.label}</span>
			</Link>
		</div>
	);
}
