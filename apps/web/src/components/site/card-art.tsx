import { cn } from "@hype/ui/lib/utils";
import Image from "next/image";

/**
 * The picture on a store or game card: one piece of art standing on a tinted
 * plate, like an item in the Mann Co. store. The files sit in public/art (TF2
 * item icons in public/art/tf2, the site's own drawings in public/art/site;
 * each folder has a CREDITS.md). Every file is a small 256px square served
 * as is (images are unoptimized site-wide), so one size fits all.
 *
 * Put it inside a `group` (the card's link or tile) and it lifts a little on
 * hover.
 */
export function CardArt({
	src,
	className,
	size = "md",
}: {
	src: string;
	className?: string;
	size?: "sm" | "md";
}) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"relative grid shrink-0 place-items-center rounded-lg bg-tint",
				size === "md" ? "size-20 sm:size-22" : "size-16",
				className
			)}
		>
			<Image
				alt=""
				className="size-[112%] max-w-none object-contain drop-shadow-[0_5px_4px_rgb(0_0_0/0.28)] transition-transform duration-300 motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:-rotate-3 motion-safe:group-hover:scale-105"
				draggable={false}
				height={256}
				src={src}
				width={256}
			/>
		</span>
	);
}
