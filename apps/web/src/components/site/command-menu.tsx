"use client";

import { Button } from "@hype/ui/components/button";
import { Kbd } from "@hype/ui/components/kbd";
import { SearchIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";

import { shortcutLabel } from "@/lib/shortcut";

// cmdk + the palette are fetched on first open (click or ⌘K), not with the shell.
const CommandPalette = dynamic(
	() => import("./command-palette").then((m) => m.CommandPalette),
	{ ssr: false }
);

const noSubscribe = () => () => undefined;

/** Apple platforms show ⌘K, everything else Ctrl K (both shortcuts work). */
function usePlatformShortcut(): string | null {
	return useSyncExternalStore(
		noSubscribe,
		() =>
			shortcutLabel(
				(navigator as Navigator & { userAgentData?: { platform?: string } })
					.userAgentData?.platform ?? navigator.platform
			),
		() => null
	);
}

/** ⌘K / Ctrl K command palette trigger: pages the viewer can open + full-site search. */
export function CommandMenu({
	variant = "bar",
}: {
	/** `rail`: a row of the desktop column. `bar`: a button in the phone top bar. */
	variant?: "bar" | "rail";
}) {
	const [open, setOpen] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const shortcut = usePlatformShortcut();

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
				e.preventDefault();
				setLoaded(true);
				setOpen((v) => !v);
			}
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, []);

	const show = () => {
		setLoaded(true);
		setOpen(true);
	};
	// Warm the chunk before the click lands.
	const warm = () => setLoaded(true);

	return (
		<>
			{variant === "rail" ? (
				// A row like the ones around it: an icon in the closed rail, the icon
				// and the word "Search" in the open one (`.rail-row` in src/rail.css).
				// It is a button that opens the palette, so it does not look like a
				// field to type in.
				<button
					className="rail-row rail-search h-12 text-[19px] leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					onClick={show}
					onFocus={warm}
					onPointerEnter={warm}
					title="Search"
					type="button"
				>
					<span className="grid w-12 shrink-0 place-items-center self-stretch">
						<SearchIcon
							aria-hidden="true"
							className="size-6 text-foreground/85"
							strokeWidth={1.8}
						/>
					</span>
					<span className="rail-label">Search</span>
					{shortcut ? <Kbd className="rail-label ml-3">{shortcut}</Kbd> : null}
				</button>
			) : (
				// The phone top bar: a button with the icon and the word, as wide as
				// its content. It opens the palette; it is not a field.
				<Button
					className="h-9 gap-2 rounded-full border-transparent bg-muted px-3.5 font-semibold text-foreground dark:border-transparent dark:bg-muted"
					onClick={show}
					onFocus={warm}
					onPointerEnter={warm}
					variant="outline"
				>
					<SearchIcon aria-hidden="true" className="size-4" />
					<span className="text-sm">Search</span>
					{shortcut ? (
						<Kbd className="hidden sm:inline-flex">{shortcut}</Kbd>
					) : null}
				</Button>
			)}
			{loaded ? <CommandPalette onOpenChange={setOpen} open={open} /> : null}
		</>
	);
}
