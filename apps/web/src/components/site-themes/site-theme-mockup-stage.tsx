"use client";

import { SITE_THEMES } from "@hype/contracts/site-themes";
import { usePhone } from "@hype/ui/hooks/use-media-query";
import { cn } from "@hype/ui/lib/utils";
import { useTheme } from "next-themes";
import { useMemo } from "react";

import type { Device } from "@/components/theme-designer/fit-frame";
import { PreviewFrame } from "@/components/theme-designer/preview-frame";
import {
	DeviceSwitch,
	TimeSwitch,
} from "@/components/theme-designer/preview-switch";
import { useStoredValue } from "@/hooks/use-stored-value";
import { ownSiteStyle } from "@/lib/site-own";

import { OwnSiteScene } from "./own-site-scene";
import type { SiteThemeMockupProps } from "./site-theme-mockup";
import { SiteThemeMockupPage } from "./site-theme-mockup-page";
import "./site-theme-sheet";

const DEVICE_KEY = "titan.site-theme-preview.device";
const TIME_KEY = "titan.site-theme-preview.time";

/**
 * The switches and the framed page. Until the viewer picks, the page is on the
 * device they hold and as light or dark as the site is.
 */
export function SiteThemeMockupStage({
	className,
	design,
	theme,
}: SiteThemeMockupProps) {
	const phone = usePhone();
	const { resolvedTheme } = useTheme();
	const [savedDevice, saveDevice] = useStoredValue(DEVICE_KEY);
	const [savedTime, saveTime] = useStoredValue(TIME_KEY);
	const own: Device = phone ? "phone" : "desktop";
	const device: Device =
		savedDevice === "desktop" || savedDevice === "phone" ? savedDevice : own;
	const dark = (savedTime ?? resolvedTheme) === "dark";
	const siteTheme = useMemo(
		() => (design ? ownSiteStyle(design) : theme),
		[design, theme]
	);
	const name = design
		? "your design"
		: SITE_THEMES.find(({ id }) => id === theme)?.name;
	return (
		<>
			<div className="flex justify-end gap-2">
				<DeviceSwitch device={device} iconOnly={phone} onDevice={saveDevice} />
				<TimeSwitch
					dark={dark}
					iconOnly={phone}
					onDark={(next) => saveTime(next ? "dark" : "light")}
				/>
			</div>
			<PreviewFrame
				className={cn("col-start-1 row-start-2 rounded-xl bg-muted", className)}
				dark={dark}
				device={device}
				fill={phone && device === "phone"}
				siteTheme={siteTheme}
				title={
					name
						? `Preview of the website in ${name}`
						: "Preview of the website in its normal look"
				}
			>
				{design ? <OwnSiteScene look={design} /> : null}
				<SiteThemeMockupPage />
			</PreviewFrame>
		</>
	);
}
