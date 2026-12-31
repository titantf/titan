"use client";

import { Button } from "@hype/ui/components/button";
import { Kbd } from "@hype/ui/components/kbd";
import { SearchIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useT } from "@/i18n/provider";
import { isSearchShortcut, shortcutLabel } from "@/lib/shortcut";

// cmdk + the palette are fetched on first open (click or ⌘K), not with the shell.
const CommandPalette = dynamic(
	() => import("./command-palette").then((m) => m.CommandPalette),
	{ ssr: false }
);
// The staff console's own search (#1126), in the same dialog.
const AdminSearchPalette = dynamic(
	() =>
		import("@/components/admin/search/admin-search-palette").then(
			(m) => m.AdminSearchPalette
		),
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

/**
 * The search button and its ⌘K / Ctrl K shortcut: the site's search, or in
 * the staff console the console's own. One of these per page.
 */
export function CommandMenu({
	scope = "site",
	variant = "bar",
}: {
	/** `console`: players, orders, staff pages and settings (#1126). */
	scope?: "console" | "site";
	/** `rail`: a row of the desktop column. `bar`: a button in the phone top bar. */
	variant?: "bar" | "rail";
}) {
	const t = useT();
	const [open, setOpen] = useState(false);
	const [loaded, setLoaded] = useState(false);
	const shortcut = usePlatformShortcut();
	const Palette = scope === "console" ? AdminSearchPalette : CommandPalette;

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (isSearchShortcut(e)) {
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
					title={t("Search")}
					type="button"
				>
					<span className="grid w-12 shrink-0 place-items-center self-stretch">
						<SearchIcon
							aria-hidden="true"
							className="size-6 text-foreground/85"
							strokeWidth={1.8}
						/>
					</span>
					<span className="rail-label">{t("Search")}</span>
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
					<span className="text-sm">{t("Search")}</span>
					{shortcut ? (
						<Kbd className="hidden sm:inline-flex">{shortcut}</Kbd>
					) : null}
				</Button>
			)}
			{loaded ? <Palette onOpenChange={setOpen} open={open} /> : null}
		</>
	);
}
