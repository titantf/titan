"use client";

// The parts of the panel with the classes that get an item, for a TF2 item
// (./spread-panel, #1912) and for one of titan.tf (./slot-spread, #7004): one
// preset or all, a line for each class, and the buttons under them.

import type { TfClass } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { DialogFooter } from "@hype/ui/components/dialog";
import type { ReactNode } from "react";

import { Choice } from "@/components/tf2/choice";
import { ClassPortrait } from "@/components/tf2/class-picker";

/** What scrolls in the panel; the buttons stay under it. */
export function PanelBody({ children }: { children: ReactNode }) {
	return (
		<div className="-mx-1 min-w-0 space-y-4 px-1 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain">
			{children}
		</div>
	);
}

export function PresetScope({
	every,
	onChange,
	title,
}: {
	/** All presets, not only the open one. */
	every: boolean;
	onChange: (every: boolean) => void;
	/** The open preset. */
	title: string;
}) {
	return (
		<fieldset aria-label="Presets" className="flex flex-wrap gap-1">
			<Choice
				className="px-3 py-1.5 text-sm"
				on={!every}
				onClick={() => onChange(false)}
			>
				{title}
			</Choice>
			<Choice
				className="px-3 py-1.5 text-sm"
				on={every}
				onClick={() => onChange(true)}
			>
				All presets
			</Choice>
		</fieldset>
	);
}

/** One class, or one preset without a class, and what happens to it. */
export function PanelLine({
	children,
	cls,
	lines,
	title,
}: {
	children?: ReactNode;
	cls?: TfClass;
	lines: readonly string[];
	title: string;
}) {
	return (
		<li className="flex min-w-0 items-center gap-2 rounded-lg bg-tint p-1.5">
			{cls ? (
				<span className="h-11 w-9 shrink-0 overflow-hidden rounded-md">
					<ClassPortrait cls={cls} />
				</span>
			) : null}
			<div className="min-w-0 flex-1 text-sm">
				<p className="font-medium">{title}</p>
				{lines.map((line) => (
					<p className="text-pretty text-muted-foreground text-xs" key={line}>
						{line}
					</p>
				))}
			</div>
			{children}
		</li>
	);
}

export function PanelButtons({
	off,
	onBack,
	onOff,
	onUse,
	use,
}: {
	/** Where it can be taken off, in words: "3 classes"; "" for nowhere. */
	off: string;
	onBack: () => void;
	onOff: () => void;
	onUse: () => void;
	/** Where it goes, in words; "" while nothing changes. */
	use: string;
}) {
	return (
		<DialogFooter className="flex-row flex-wrap justify-end">
			{off ? (
				<Button className="mr-auto" onClick={onOff} variant="ghost">
					Take it off {off}
				</Button>
			) : null}
			<Button onClick={onBack} variant="outline">
				Back
			</Button>
			<Button disabled={!use} onClick={onUse}>
				{use ? `Use on ${use}` : "Use"}
			</Button>
		</DialogFooter>
	);
}
