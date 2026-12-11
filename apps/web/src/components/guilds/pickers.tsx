"use client";

import type {
	GuildColor,
	GuildEmblem,
	GuildJoinMode,
} from "@hype/contracts/guilds-limits";
import {
	GUILD_COLORS,
	GUILD_EMBLEMS,
	GUILD_JOIN_MODES,
} from "@hype/contracts/guilds-limits";
import { cn } from "@hype/ui/lib/utils";

import { EMBLEM_ICONS, EMBLEM_LABELS } from "./emblem";

const COLOR_NAMES: Record<GuildColor, string> = {
	"#14b8a6": "Teal",
	"#22c55e": "Green",
	"#3b82f6": "Blue",
	"#64748b": "Slate",
	"#6366f1": "Indigo",
	"#a855f7": "Purple",
	"#ec4899": "Pink",
	"#eab308": "Yellow",
	"#ef4444": "Red",
	"#f97316": "Orange",
};

export const JOIN_MODE_LABELS: Record<GuildJoinMode, string> = {
	invite: "Invite only",
	open: "Open: anyone can join",
	request: "Request: officers accept",
};

/** Swatch radios (native inputs, visually hidden; the swatch shows focus). */
export function ColorPicker({
	name,
	onChange,
	value,
}: {
	name: string;
	onChange: (value: GuildColor) => void;
	value: GuildColor;
}) {
	return (
		<fieldset className="space-y-2">
			<legend className="font-medium text-sm">Colour</legend>
			<div className="flex flex-wrap gap-2">
				{GUILD_COLORS.map((color) => (
					<label className="cursor-pointer" key={color}>
						<input
							checked={value === color}
							className="peer sr-only"
							name={name}
							onChange={() => onChange(color)}
							type="radio"
							value={color}
						/>
						<span className="sr-only">{COLOR_NAMES[color]}</span>
						<span
							aria-hidden
							className="block size-7 rounded-full border-2 border-transparent ring-offset-2 ring-offset-background peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-ring peer-focus-visible:outline-offset-4"
							style={{ backgroundColor: color }}
						/>
					</label>
				))}
			</div>
		</fieldset>
	);
}

export function EmblemPicker({
	color,
	name,
	onChange,
	value,
}: {
	color: string;
	name: string;
	onChange: (value: GuildEmblem) => void;
	value: GuildEmblem;
}) {
	return (
		<fieldset className="space-y-2">
			<legend className="font-medium text-sm">Emblem</legend>
			<div className="flex flex-wrap gap-2">
				{GUILD_EMBLEMS.map((emblem) => {
					const Icon = EMBLEM_ICONS[emblem];
					const active = value === emblem;
					return (
						<label className="cursor-pointer" key={emblem}>
							<input
								checked={active}
								className="peer sr-only"
								name={name}
								onChange={() => onChange(emblem)}
								type="radio"
								value={emblem}
							/>
							<span className="sr-only">{EMBLEM_LABELS[emblem]}</span>
							<span
								aria-hidden
								className={cn(
									"flex size-9 items-center justify-center rounded-lg bg-tint text-muted-foreground hover:bg-tint-strong peer-focus-visible:outline-2 peer-focus-visible:outline-ring peer-focus-visible:outline-offset-2",
									active && "text-white"
								)}
								style={active ? { backgroundColor: color } : undefined}
							>
								<Icon className="size-4" />
							</span>
						</label>
					);
				})}
			</div>
		</fieldset>
	);
}

export function JoinModePicker({
	name,
	onChange,
	value,
}: {
	name: string;
	onChange: (value: GuildJoinMode) => void;
	value: GuildJoinMode;
}) {
	return (
		<fieldset className="space-y-2">
			<legend className="font-medium text-sm">Who can join</legend>
			<div className="grid gap-1.5">
				{GUILD_JOIN_MODES.map((mode) => (
					<label className="flex items-center gap-2 text-sm" key={mode}>
						<input
							checked={value === mode}
							className="size-4 accent-foreground"
							name={name}
							onChange={() => onChange(mode)}
							type="radio"
							value={mode}
						/>
						{JOIN_MODE_LABELS[mode]}
					</label>
				))}
			</div>
		</fieldset>
	);
}
