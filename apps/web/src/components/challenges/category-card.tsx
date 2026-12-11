"use client";

import { cn } from "@hype/ui/lib/utils";
import { ClockIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Highlight } from "@/components/site/highlight";

import type { HubCategory } from "./types";

const GRADIENTS = [
	"from-zinc-900 via-zinc-700 to-zinc-500",
	"from-neutral-950 via-neutral-800 to-stone-600",
	"from-slate-950 via-slate-800 to-zinc-600",
	"from-stone-950 via-zinc-800 to-neutral-500",
];

/** Stable pick so the fallback banner doesn't change between renders. */
function gradientFor(id: string): string {
	let hash = 0;
	for (const ch of id) {
		hash = (hash * 31 + ch.charCodeAt(0)) % 997;
	}
	return GRADIENTS[hash % GRADIENTS.length] ?? GRADIENTS[0] ?? "";
}

const isImageUrl = (banner: string) =>
	banner.startsWith("https://") ||
	banner.startsWith("http://") ||
	banner.startsWith("/");

/**
 * Category banner card. Legacy banner: '' → random background,
 * 'animated_rainbow' → animated gradient, else an image URL.
 */
export function CategoryCard({
	category,
	count,
	expiring,
	onOpen,
	footer,
	words = [],
}: {
	category: HubCategory;
	count: number;
	expiring: boolean;
	footer?: ReactNode;
	onOpen: () => void;
	/** Searched words to mark in the name. */
	words?: readonly string[];
}) {
	const image = isImageUrl(category.banner) ? category.banner : null;
	const rainbow = category.banner === "animated_rainbow";
	return (
		<button
			className="group relative flex h-56 w-full flex-col justify-end overflow-hidden rounded-xl border text-left text-white"
			onClick={onOpen}
			type="button"
		>
			<div
				className={cn(
					"absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-105",
					!image && "bg-gradient-to-br",
					!(image || rainbow) && gradientFor(category.id),
					rainbow &&
						"animate-pulse from-fuchsia-600 via-amber-500 to-sky-500 [animation-duration:6s]"
				)}
				style={image ? { backgroundImage: `url(${image})` } : undefined}
			/>
			<div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/10" />
			<div className="relative space-y-1 p-4">
				<div className="flex items-center gap-2">
					<h3 className="text-lg leading-tight font-semibold">
						<Highlight text={category.name} words={words} />
					</h3>
					{expiring ? (
						<ClockIcon
							aria-label="One or more challenge sets in this category will expire."
							className="size-4 text-amber-300"
						/>
					) : null}
				</div>
				{category.description ? (
					<p className="line-clamp-2 text-xs whitespace-pre-line text-white/75">
						{category.description}
					</p>
				) : null}
				<p className="font-mono text-[11px] tracking-wider text-white/60 uppercase">
					{count} {count === 1 ? "set" : "sets"}
				</p>
				{footer}
			</div>
		</button>
	);
}
