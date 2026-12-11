"use client";

// Settings > Customization: the page background made in Easy SFM. Shows
// it small, sets how dim it sits, takes it away, or sends the player to
// Easy SFM to make one.

import { Button } from "@hype/ui/components/button";
import { ClapperboardIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";

import { SettingRow } from "@/components/core/setting-controls";

import { Choice } from "../choice";
import {
	clearPageBackground,
	DIMS,
	setPageBackgroundDim,
	usePageBackground,
} from "./page-background-store";

/** How dim the picture sits: three filled words in a row. */
export function DimPicker({ disabled }: { disabled?: boolean }) {
	const { dim } = usePageBackground();
	return (
		<fieldset aria-label="How dim" className="flex gap-1">
			{DIMS.map((entry) => (
				<Choice
					className="h-8 px-2.5 text-sm font-medium"
					disabled={disabled}
					key={entry.id}
					on={entry.id === dim}
					onClick={() => setPageBackgroundDim(entry.id)}
				>
					{entry.name}
				</Choice>
			))}
		</fieldset>
	);
}

export function PageBackgroundRow() {
	const { url } = usePageBackground();
	if (!url) {
		return (
			<SettingRow
				description="Film a scene in Easy SFM and set it behind every page. Saved on this device."
				label="Page background"
			>
				<Button
					nativeButton={false}
					render={<Link href="/sfm" />}
					variant="secondary"
				>
					<ClapperboardIcon aria-hidden />
					Make one
				</Button>
			</SettingRow>
		);
	}
	return (
		<SettingRow
			description="Your Easy SFM scene behind every page. Hidden with the quiet look. Saved on this device."
			label="Page background"
		>
			<div className="flex flex-wrap items-center gap-2">
				{/* biome-ignore lint/performance/noImgElement: a blob URL from this browser. */}
				<img
					alt="Your page background"
					className="aspect-video h-8 rounded-md object-cover"
					height={32}
					src={url}
					width={57}
				/>
				<DimPicker />
				<Button
					nativeButton={false}
					render={<Link href="/sfm" />}
					size="sm"
					variant="ghost"
				>
					<ClapperboardIcon aria-hidden />
					New
				</Button>
				<Button
					aria-label="Remove page background"
					onClick={() => clearPageBackground()}
					size="icon"
					variant="ghost"
				>
					<Trash2Icon aria-hidden />
				</Button>
			</div>
		</SettingRow>
	);
}
