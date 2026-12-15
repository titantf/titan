"use client";

import {
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
} from "@hype/ui/components/dropdown-menu";
import { cn } from "@hype/ui/lib/utils";
import {
	HistoryIcon,
	type LucideIcon,
	MonitorIcon,
	MoonIcon,
	SunIcon,
} from "lucide-react";

import { useMode } from "@/hooks/use-mode";
import type { ModeId } from "@/lib/mode";

/** The menus' themes. Lights out and Dark both read as "Dark" here. */
const THEMES = [
	{ icon: SunIcon, id: "light", name: "Light" },
	{ icon: MoonIcon, id: "dark", name: "Dark" },
	{ icon: MonitorIcon, id: "system", name: "System" },
	{ icon: HistoryIcon, id: "classic", name: "Classic Titan" },
] as const satisfies readonly { icon: LucideIcon; id: ModeId; name: string }[];

type ThemeId = (typeof THEMES)[number]["id"];

function useThemeOption() {
	const { current, pick } = useMode();
	const value: ThemeId =
		current === "lightsout" ? "dark" : (current ?? "system");
	// Dark keeps the dark depth there is (graphite or black); the depth changes
	// only on the way into or out of Classic Titan (lib/mode.ts `settle`).
	const choose = (id: ThemeId) => pick(id, { keepDepth: true });
	return { choose, value };
}

/** Desktop: the "Theme" submenu of the account and Explore menus. */
export function ThemeSubmenu({
	rowClassName,
	tileClassName,
}: {
	rowClassName: string;
	tileClassName: string;
}) {
	const { choose, value } = useThemeOption();
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger className={rowClassName}>
				<span className={tileClassName}>
					<SunIcon />
				</span>
				Theme
			</DropdownMenuSubTrigger>
			<DropdownMenuSubContent className="w-44 p-1.5" sideOffset={6}>
				<DropdownMenuRadioGroup
					onValueChange={(next) => {
						const option = THEMES.find((theme) => theme.id === next);
						if (option) {
							choose(option.id);
						}
					}}
					value={value}
				>
					{THEMES.map((option) => (
						<DropdownMenuRadioItem
							className="gap-2.5 rounded-lg py-1.5 [&_svg]:text-muted-foreground"
							key={option.id}
							value={option.id}
						>
							<option.icon />
							{option.name}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
}

/** Phone: the theme as a pill of icon buttons, beside the word "Theme". */
export function ThemePill() {
	const { choose, value } = useThemeOption();
	return (
		<div className="flex rounded-full bg-background/70 p-0.5 dark:bg-background/45">
			{THEMES.map((option) => (
				<button
					aria-label={option.name}
					aria-pressed={value === option.id}
					className={cn(
						"grid h-8 w-10 place-items-center rounded-full text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4",
						value === option.id && "bg-foreground text-background"
					)}
					key={option.id}
					onClick={() => choose(option.id)}
					type="button"
				>
					<option.icon aria-hidden="true" />
				</button>
			))}
		</div>
	);
}
