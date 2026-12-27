"use client";

import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { ThemeLook } from "@hype/contracts/theme-look";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type ReactNode, useMemo, useState } from "react";

import { ownSiteStyle } from "@/lib/site-own";

import type { Device } from "./fit-frame";
import { PreviewFrame } from "./preview-frame";
import { type PreviewPlayer, PreviewProfile } from "./preview-profile";
import { DeviceSwitch, TimeSwitch } from "./preview-switch";
import "@/components/site-themes/site-theme-sheet";

// The player card and all it reads, from the first look at it on.
const PreviewPopover = dynamic(
	() => import("./preview-popover").then((m) => m.PreviewPopover),
	{ ssr: false }
);

const PreviewSite = dynamic(
	() => import("./preview-site").then((m) => m.PreviewSite),
	{ ssr: false }
);

const THEME_DEVICES: readonly Device[] = ["desktop", "phone", "card", "site"];
/** A phone has no room to show a desktop. */
const PHONE_DEVICES: readonly Device[] = ["phone", "card", "site"];

/** What the preview shows: the player card, the website or the profile. */
function Shown({
	device,
	flair,
	look,
	player,
}: {
	device: Device;
	flair: FlairLoadout;
	look: ThemeLook;
	player: PreviewPlayer;
}) {
	if (device === "site") {
		return <PreviewSite look={look} />;
	}
	return device === "card" ? (
		<PreviewPopover flair={flair} look={look} player={player} />
	) : (
		<PreviewProfile flair={flair} look={look} player={player} />
	);
}

/** The member's profile, or the website, in the unsaved look. */
export function Preview({
	actions,
	className,
	dark,
	flair,
	look,
	onDark,
	player,
	steps,
	wide,
}: {
	/** What else sits on the scene (a phone's "Surprise me"). */
	actions?: ReactNode;
	className?: string;
	dark: boolean;
	flair: FlairLoadout;
	look: ThemeLook;
	/** Light or dark: also the set of colors being edited. */
	onDark: (dark: boolean) => void;
	player: PreviewPlayer;
	/** A phone's undo and redo: under the switches, clear of the name. */
	steps?: ReactNode;
	/** There is room for the desktop and the phone; else it is a phone. */
	wide: boolean;
}) {
	const [picked, setPicked] = useState<Device>("desktop");
	const device =
		wide || picked === "card" || picked === "site" ? picked : "phone";
	const site = device === "site";
	const siteTheme = useMemo(
		() => (site ? ownSiteStyle(look) : undefined),
		[look, site]
	);
	return (
		<section
			aria-label="Preview"
			className={cn("relative overflow-hidden bg-muted", className)}
		>
			<PreviewFrame
				className="size-full"
				dark={dark}
				device={device}
				fill={!wide}
				siteTheme={siteTheme}
				title={site ? "Preview of the website" : "Preview of your profile"}
			>
				<Shown device={device} flair={flair} look={look} player={player} />
			</PreviewFrame>
			<div className="absolute top-2 right-2 flex max-w-full flex-wrap justify-end gap-2 pl-2 lg:top-3 lg:right-3">
				<DeviceSwitch
					device={device}
					devices={wide ? THEME_DEVICES : PHONE_DEVICES}
					iconOnly={!wide}
					onDevice={setPicked}
				/>
				<TimeSwitch dark={dark} iconOnly={!wide} onDark={onDark} />
				{actions}
			</div>
			{steps ? <div className="absolute top-17 right-2">{steps}</div> : null}
		</section>
	);
}
