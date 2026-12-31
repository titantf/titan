"use client";

import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon, InboxIcon, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { SnowCap } from "@/components/seasonal/snow-cap";
import { cssUrl } from "@/lib/css-url";

/**
 * One widget of the right panel: the look of the panel's blocks
 * (social/home-rail.tsx RailBlock), filled, borderless, a display heading and
 * an optional link on the right.
 */
export function WidgetCard({
	action,
	children,
	className,
	title,
}: {
	action?: ReactNode;
	children: ReactNode;
	className?: string;
	title: ReactNode;
}) {
	return (
		<section className={cn("relative rounded-2xl bg-muted/60 p-4", className)}>
			<SnowCap />
			<div className="mb-3 flex items-baseline justify-between gap-3">
				<h2 className="font-display font-extrabold text-[22px] uppercase leading-none">
					{title}
				</h2>
				{action}
			</div>
			{children}
		</section>
	);
}

/** "All servers →": the widget's own page, in the same tab. */
export function WidgetLink({
	children,
	href,
}: {
	children: ReactNode;
	href: string;
}) {
	return (
		<Link
			className="flex shrink-0 items-center gap-1 font-semibold text-brand-text text-xs hover:underline"
			href={href as Route}
		>
			{children} <ArrowRightIcon aria-hidden="true" className="size-3" />
		</Link>
	);
}

/**
 * What a widget says when it has nothing to show: the same soft picture tile
 * as its rows (#977), so an empty widget is never text only, and one plain
 * line. `icon` names the widget's subject; a tray by default.
 */
export function WidgetEmpty({
	children,
	icon = InboxIcon,
}: {
	children: ReactNode;
	icon?: LucideIcon;
}) {
	return (
		<div className="flex items-center gap-3">
			<WidgetThumb icon={icon} />
			<p className="min-w-0 flex-1 text-muted-foreground text-sm">{children}</p>
		</div>
	);
}

/** While a widget's data loads: grey bars where its rows go, no words. */
export function WidgetLoading({ rows = 2 }: { rows?: number }) {
	return (
		<div aria-busy="true" className="space-y-2">
			{Array.from({ length: rows }, (_, index) => (
				<div
					className="h-9 animate-pulse rounded-xl bg-foreground/[0.06]"
					// biome-ignore lint/suspicious/noArrayIndexKey: fixed bars
					key={index}
				/>
			))}
		</div>
	);
}

/**
 * Pixels across that a wide tile's picture needs on a sharp screen (#1459):
 * a 16:9 picture fills the 40px height at 71px.
 */
export const WIDE_THUMB_PX = 142;

/** The tile's CSS background: the picture, with the fallback under it. */
export const thumbLayers = (src: string, fallback?: string) =>
	fallback && fallback !== src
		? `${cssUrl(src)}, ${cssUrl(fallback)}`
		: cssUrl(src);

/**
 * A row's picture (#977): the same rounded tile in every widget, so no row
 * is text only. A picture fills it (cover); without one, `icon` sits on the
 * soft tile, or `children` (an item or crop sprite). Square 40 px, or wide
 * 64 x 40 for banners and map covers. Decorative: the row's text names it.
 * `fallback` sits under `src`, so a picture that fails to load (a dead
 * link) shows the fallback instead of an empty tile.
 */
export function WidgetThumb({
	children,
	className,
	fallback,
	icon: Icon,
	shape = "square",
	src,
}: {
	children?: ReactNode;
	className?: string;
	fallback?: string;
	icon?: LucideIcon;
	shape?: "square" | "wide";
	src?: string | null;
}) {
	let inner: ReactNode = null;
	if (!src) {
		inner = Icon ? <Icon className="size-5" /> : children;
	}
	return (
		<span
			aria-hidden="true"
			className={cn(
				"relative grid shrink-0 place-items-center overflow-hidden rounded-lg bg-center bg-cover bg-foreground/[0.06] text-muted-foreground",
				shape === "wide" ? "h-10 w-16" : "size-10",
				className
			)}
			style={src ? { backgroundImage: thumbLayers(src, fallback) } : undefined}
		>
			{inner}
		</span>
	);
}

const STATUS_TONES = {
	/** Running now: red with a pulsing dot (the events pages' Live badge). */
	live: "bg-red-600 text-white",
	/** Done and waiting for the player: brand. */
	ready: "bg-brand text-brand-foreground",
	/** Not started yet: quiet. */
	soon: "bg-foreground/[0.08] text-muted-foreground",
} as const;

/** A row's state at a glance: Live, Up next, Ready. */
export function WidgetStatus({
	children,
	tone,
}: {
	children: ReactNode;
	tone: keyof typeof STATUS_TONES;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-4 shrink-0 items-center gap-1 rounded-full px-1.5 font-semibold text-[10px] uppercase leading-none tracking-wider",
				STATUS_TONES[tone]
			)}
		>
			{tone === "live" ? (
				<span className="relative flex size-1.5">
					<span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75 motion-reduce:hidden" />
					<span className="relative inline-flex size-1.5 rounded-full bg-white" />
				</span>
			) : null}
			{children}
		</span>
	);
}

/** A small pill button (Join, Watch, a link to the page). */
export function WidgetButton({
	children,
	external = false,
	href,
	label,
	onClick,
}: {
	children: ReactNode;
	/** steam:// links and other apps: a plain anchor. */
	external?: boolean;
	href: string;
	/** The accessible name when the visible word is short ("Join"). */
	label?: string;
	onClick?: () => void;
}) {
	const className =
		"inline-flex h-7 shrink-0 items-center rounded-full bg-brand px-3 font-semibold text-brand-foreground text-xs outline-none transition-colors hover:bg-brand/90 focus-visible:ring-2 focus-visible:ring-ring";
	return external ? (
		<a aria-label={label} className={className} href={href} onClick={onClick}>
			{children}
		</a>
	) : (
		<Link
			aria-label={label}
			className={className}
			href={href as Route}
			onClick={onClick}
		>
			{children}
		</Link>
	);
}
