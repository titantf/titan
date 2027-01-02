"use client";

import { DropdownMenuSwitchItem } from "@hype/ui/components/dropdown-menu";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { MusicIcon, PanelLeftDashedIcon, PanelLeftIcon } from "lucide-react";

import { MUSIC_TOGGLE_ATTR } from "@/components/seasonal/music/music-setting";
import { useMusicToggle } from "@/components/seasonal/music/music-toggle";
import { useLook } from "@/hooks/use-look";
import { setRailKeptOpen, useRailKeptOpen } from "@/hooks/use-rail-kept-open";
import { useT } from "@/i18n/provider";
import { useSetSiteChoice } from "./site-choice-sync";

/** Marks the music switch: its own press does not also start the music. */
const MUSIC = { [MUSIC_TOGGLE_ATTR]: "" };

/**
 * Desktop account and Explore menus: "Holiday music" (while the site has
 * a tune to play), "Keep sidebar open" and, on a window wide enough for it,
 * "Menu beside the page" as switch rows under Theme and Accent colour, label left, switch
 * right (#1218). The staff console has the same menu, so each is one setting
 * for both (#1665).
 */
export function DisplaySwitchItems({
	rowClassName,
	tileClassName,
}: {
	rowClassName: string;
	tileClassName: string;
}) {
	const t = useT();
	const music = useMusicToggle();
	const keptOpen = useRailKeptOpen();
	const { look } = useLook();
	const setChoice = useSetSiteChoice();
	return (
		<>
			{music ? (
				<DropdownMenuSwitchItem
					{...MUSIC}
					checked={music.on}
					className={rowClassName}
					onCheckedChange={(checked) => music.set(checked)}
				>
					<span className={tileClassName}>
						<MusicIcon aria-hidden="true" />
					</span>
					{t("Holiday music")}
				</DropdownMenuSwitchItem>
			) : null}
			<DropdownMenuSwitchItem
				checked={keptOpen}
				className={rowClassName}
				onCheckedChange={(checked) => setRailKeptOpen(checked)}
			>
				<span className={tileClassName}>
					<PanelLeftIcon aria-hidden="true" />
				</span>
				{t("Keep sidebar open")}
			</DropdownMenuSwitchItem>
			{look.fullWidth || look.quiet ? null : (
				<DropdownMenuSwitchItem
					checked={look.navDock}
					// The width it needs (src/site-looks.css).
					className={cn(rowClassName, "max-[90rem]:hidden")}
					onCheckedChange={(checked) => setChoice("navDock", checked)}
				>
					<span className={tileClassName}>
						<PanelLeftDashedIcon aria-hidden="true" />
					</span>
					{t("Menu beside the page")}
				</DropdownMenuSwitchItem>
			)}
		</>
	);
}

/**
 * Phone sheets: the music switch as a row under Theme and Snow, the same
 * label-left, switch-right row. Phones have no sidebar to keep open.
 */
export function DisplaySwitchRows() {
	const t = useT();
	const music = useMusicToggle();
	if (!music) {
		return null;
	}
	return (
		<div className="flex items-center justify-between gap-2">
			<span className="font-medium text-sm">{t("Holiday music")}</span>
			<Switch
				{...MUSIC}
				aria-label={t("Holiday music")}
				checked={music.on}
				onCheckedChange={(checked) => music.set(checked)}
			/>
		</div>
	);
}
