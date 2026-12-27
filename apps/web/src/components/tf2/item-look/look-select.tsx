"use client";

// Picks one skin or effect of a long list: a menu with a search box on a
// computer, a drawer from the bottom (half the screen) with the same list on
// a phone. The short lists use the site's OptionSelect instead.

import { DEFAULT_ASSET_BASE, iconUrl } from "@hype/tf-stage";
import { BottomSheet } from "@hype/ui/components/bottom-sheet";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@hype/ui/components/command";
import {
	type OptionMark,
	OptionRow,
	OptionSign,
} from "@hype/ui/components/option-row";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { selectTriggerClass } from "@hype/ui/components/select";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

export interface LookOption {
	id: number;
	/** Shown in front of the name, here and on the button. */
	mark?: OptionMark | undefined;
	name: string;
	/** A short line after the name (a skin's grade). */
	note?: string | undefined;
	/** An icon path or a full address; null leaves its place empty. */
	picture?: string | null | undefined;
}

/** The row that takes the pick off. */
const NONE = "none";
const SPACES = /\s+/;

const ACCENTS = /\p{M}+/gu;

/** Small letters without accents, so "uber" finds "Über Blaze". */
const plain = (text: string) =>
	text.normalize("NFD").replace(ACCENTS, "").toLowerCase();

/** A row stays while its words hold every word typed. */
export function matches(
	_value: string,
	search: string,
	words?: string[]
): number {
	const text = plain((words ?? []).join(" "));
	return plain(search)
		.split(SPACES)
		.every((word) => text.includes(word))
		? 1
		: 0;
}

function Picture({ picture }: { picture: string | null }) {
	return (
		<span className="flex size-9 shrink-0 items-center justify-center">
			{picture ? (
				// biome-ignore lint/performance/noImgElement: item pictures are static files served as they are (no next/image loader)
				<img
					alt=""
					className="size-full object-contain"
					decoding="async"
					height={36}
					loading="lazy"
					src={iconUrl(DEFAULT_ASSET_BASE, picture)}
					width={36}
				/>
			) : null}
		</span>
	);
}

export interface LookSelectProps {
	/** Goes on the button. */
	className?: string;
	disabled?: boolean;
	id: string;
	/** What is picked ("Skin"), the drawer's title. */
	label: string;
	/** The row that takes the pick off ("Any skin", "No skin"); left out where
	 * something is always picked. */
	none?: string;
	onPick: (id: number | undefined) => void;
	options: readonly LookOption[];
	/** Shown on the button while nothing is picked. */
	placeholder: string;
	/** The search box's hint ("Search skins"). */
	search: string;
	value: number | undefined;
}

function LookList({
	className,
	label,
	none,
	onPick,
	options,
	search,
	value,
}: Omit<LookSelectProps, "className" | "disabled" | "id" | "placeholder"> & {
	className: string;
}) {
	return (
		<Command
			className="min-h-0 flex-1 bg-transparent"
			defaultValue={value === undefined ? NONE : String(value)}
			filter={matches}
			label={label}
		>
			<CommandInput aria-label={search} placeholder={search} />
			<CommandList className={className} data-sheet-body="">
				<CommandEmpty>Nothing by that name.</CommandEmpty>
				<CommandGroup>
					{none === undefined ? null : (
						<CommandItem
							data-checked={value === undefined}
							keywords={[none]}
							onSelect={() => onPick(undefined)}
							value={NONE}
						>
							{none}
						</CommandItem>
					)}
					{options.map((option) => (
						<CommandItem
							data-checked={option.id === value}
							key={option.id}
							keywords={[option.name, option.note ?? ""]}
							onSelect={() => onPick(option.id)}
							value={String(option.id)}
						>
							{option.picture === undefined ? null : (
								<Picture picture={option.picture} />
							)}
							<OptionRow
								mark={option.mark}
								name={option.name}
								note={option.note}
							/>
						</CommandItem>
					))}
				</CommandGroup>
			</CommandList>
		</Command>
	);
}

export function LookSelect({
	className,
	disabled,
	id,
	placeholder,
	...list
}: LookSelectProps) {
	const phone = useIsMobile();
	const [open, setOpen] = useState(false);
	const { label, onPick, options, value } = list;
	const picked = options.find((option) => option.id === value);
	const pick = (next: number | undefined) => {
		setOpen(false);
		if (next !== value) {
			onPick(next);
		}
	};
	const trigger = {
		className: cn(selectTriggerClass, "w-full", className),
		"data-placeholder": picked ? undefined : "",
		"data-size": "default",
		disabled,
		id,
	};
	const face = (
		<>
			<OptionSign mark={picked?.mark} small />
			<span className="min-w-0 flex-1 truncate text-left">
				{picked?.name ?? placeholder}
			</span>
			<ChevronDownIcon aria-hidden className="text-muted-foreground" />
		</>
	);

	if (phone) {
		return (
			<>
				<button
					{...trigger}
					aria-expanded={open}
					aria-haspopup="dialog"
					onClick={() => setOpen(true)}
					type="button"
				>
					{face}
				</button>
				<BottomSheet onOpenChange={setOpen} open={open} title={label}>
					<LookList {...list} className="max-h-none flex-1" onPick={pick} />
				</BottomSheet>
			</>
		);
	}
	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger {...trigger}>{face}</PopoverTrigger>
			<PopoverContent
				align="start"
				aria-label={label}
				className="w-(--anchor-width) min-w-72 gap-0 p-0"
			>
				<LookList
					{...list}
					className="max-h-[min(20rem,45dvh)]"
					onPick={pick}
				/>
			</PopoverContent>
		</Popover>
	);
}
