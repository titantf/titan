import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

/** Shared small parts of the front page (landing.tsx and its bands). */

export const DISPLAY = "font-display font-black uppercase";
export const KICKER =
	"font-bold font-display text-sm uppercase tracking-[0.12em]";

/**
 * The landing sits in the site's page column. Its colour bands (the hero, the
 * ticker) run edge to edge in a narrow column; from the `@2xl` column width
 * (the same query as the chapters' 20px padding) they are inset blocks, so
 * their edges line up with the chapters at every width.
 */
export const LANDING_INSET = "@2xl:mx-5";
export const LANDING_BAND = `${LANDING_INSET} @2xl:rounded-[28px]`;

/** Community art in a frame that sits a little crooked, like a pinned print. */
export function Print({
	alt,
	caption,
	className,
	settle = true,
	sizes = "(min-width: 1024px) 420px, 90vw",
	src,
}: {
	alt: string;
	caption?: string;
	className?: string;
	/** Settle into place while scrolling in. Off for prints that already move. */
	settle?: boolean;
	sizes?: string;
	src: string;
}) {
	return (
		<figure
			className={cn(
				"overflow-hidden rounded-[18px] bg-[var(--tl-cream)] p-1.5 text-[var(--tl-ink)] shadow-[0_18px_40px_-18px_rgb(0_0_0/0.55)]",
				settle && "tl-settle",
				className
			)}
		>
			<Image
				alt={alt}
				className="h-auto w-full rounded-[13px]"
				height={675}
				sizes={sizes}
				src={src}
				width={1200}
			/>
			{caption ? (
				<figcaption className="px-2 pt-1.5 pb-0.5 font-semibold text-xs">
					{caption}
				</figcaption>
			) : null}
		</figure>
	);
}

export function TextLink({
	children,
	className,
	href,
}: {
	children: ReactNode;
	className?: string;
	href: Parameters<typeof Link>[0]["href"];
}) {
	return (
		<Link
			className={cn(
				"group inline-flex h-12 items-center gap-2 rounded-full border-2 border-current px-5 font-bold text-[15px] outline-none transition-colors hover:bg-current/10 focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2 focus-visible:ring-offset-transparent",
				className
			)}
			href={href}
		>
			{children}
			<ArrowRightIcon
				aria-hidden="true"
				className="size-4 transition-transform group-hover:translate-x-0.5"
			/>
		</Link>
	);
}
