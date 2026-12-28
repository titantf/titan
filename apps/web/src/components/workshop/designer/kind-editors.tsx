"use client";

import {
	DEATH_RAGDOLL_LOOK_KEYS,
	DEATH_RAGDOLL_LOOKS,
} from "@hype/contracts/death-ragdolls";
import { DIVIDER_SYMBOLS } from "@hype/contracts/item-effects";
import {
	ITEM_TEXT_PALETTE,
	normalizeItemText,
	textLength,
} from "@hype/contracts/item-text-rules";
import type { DesignerKind } from "@hype/contracts/workshop-designer";
import { textProblem, textProblemText } from "@hype/contracts/workshop-text";
import {
	titleProblem,
	titleProblemText,
} from "@hype/contracts/workshop-titles";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useId } from "react";

import { CustomPaintEditor } from "@/components/paint/custom-paint-editor";
import { HeartText } from "@/components/social/heart-text";

import { ColorField, type Swatch } from "./color-field";
import {
	type DesignState,
	kindColor,
	lineOf,
	titleColorProblem,
} from "./designer-state";
import { RagdollPicture } from "./ragdoll-picture";

type Update = (patch: Partial<DesignState>) => void;

interface EditorProps {
	kind: DesignerKind;
	state: DesignState;
	update: Update;
}

/** The game's 16 text colours as quick picks under the colour picker. */
const TEXT_SWATCHES: readonly Swatch[] = ITEM_TEXT_PALETTE.map((color) => ({
	hex: color.hex.slice(1).toLowerCase(),
	name: color.name,
}));

/** What to type, per text kind and title. */
const LINE_LABEL: Partial<Record<DesignerKind["id"], string>> = {
	"building-title": "Words above your buildings",
	"chat-bubble": "Your phrase",
	"dead-tag": "Your tag",
	"death-card": "Your quote",
	"gravestone-message": "Your message",
	"hud-title": "Title",
	"join-message": "Join line",
	"join-team-message": "Team line",
	"leave-message": "Leave line",
	"prefix-divider": "Divider",
	"spectator-tag": "Your tag",
	title: "Your title",
};

const LINE_PLACEHOLDER: Partial<Record<DesignerKind["id"], string>> = {
	"building-title": "Dispenser Here",
	"chat-bubble": "Need a hand here!",
	"death-card": "You got lucky.",
	"gravestone-message": "I had one job",
	"hud-title": "Rocket Jumper",
	title: "Rocket Man",
};

function helpFor(kind: DesignerKind): string {
	const spec = kind.text;
	if (spec?.kind === "divider") {
		return "Pick symbols below.";
	}
	if (spec?.placeholders.includes("team")) {
		return "{name} becomes your name, {team} becomes RED or BLU.";
	}
	if (spec?.placeholders.includes("name")) {
		return "{name} becomes your name.";
	}
	return "Plain text, one line.";
}

/** `line` with `{name}` added at the end, after a space. */
const withPlaceholder = (line: string, name: string): string =>
	`${line}${line && !line.endsWith(" ") ? " " : ""}{${name}}`;

/** Buttons that add the game's Prefix Divider symbols. */
function SymbolPicker({
	full,
	line,
	setLine,
}: {
	full: boolean;
	line: string;
	setLine: (next: string) => void;
}) {
	return (
		<div className="flex flex-wrap gap-1">
			{DIVIDER_SYMBOLS.map((symbol) => (
				<Button
					aria-label={`Add ${symbol}`}
					disabled={full}
					key={symbol}
					onClick={() => setLine(`${line.trim()}${symbol}`)}
					size="icon-sm"
					type="button"
					variant="secondary"
				>
					<HeartText>{symbol}</HeartText>
				</Button>
			))}
			<Button
				disabled={!line}
				onClick={() => setLine("")}
				size="sm"
				type="button"
				variant="ghost"
			>
				Clear
			</Button>
		</div>
	);
}

/** The line of a text kind or a title, with its check and what adds to it. */
function LineField({
	children,
	help,
	kind,
	problem,
	setLine,
	value,
}: {
	/** Buttons that add to the line. */
	children?: ReactNode;
	/** Under the field while nothing is wrong. */
	help: string;
	kind: DesignerKind;
	problem: string | null;
	setLine: (next: string) => void;
	value: string;
}) {
	const id = useId();
	return (
		<div className="grid gap-2">
			<Label htmlFor={id}>{LINE_LABEL[kind.id] ?? "Text"}</Label>
			<Input
				aria-describedby={`${id}-help`}
				aria-invalid={problem ? true : undefined}
				autoComplete="off"
				id={id}
				onChange={(event) => setLine(event.target.value)}
				placeholder={LINE_PLACEHOLDER[kind.id]}
				spellCheck={false}
				value={value}
			/>
			{children}
			<p
				className={cn(
					"text-xs tabular-nums",
					problem ? "text-destructive" : "text-muted-foreground"
				)}
				id={`${id}-help`}
				role={problem ? "alert" : undefined}
			>
				{problem ?? help}
			</p>
		</div>
	);
}

/**
 * One line of plain text and its colour (the text kinds), checked with the
 * game's own rules as the player types. The colour uses the same full picker
 * as Name Tag, Name Paint and Chat Paint. A kind the game always draws in
 * its own colours has no picker.
 */
export function TextKindEditor({ kind, state, update }: EditorProps) {
	const line = lineOf(state);
	const spec = kind.text;
	const setLine = (next: string) =>
		update({ texts: { ...state.texts, [kind.id]: next } });
	const text = normalizeItemText(line);
	// An empty field is not an error yet: the hint says what to type.
	const problem = text ? textProblem(kind, text) : null;
	const length = textLength(text);
	const max = spec?.maxLength ?? 0;
	const unit = spec?.kind === "divider" ? "symbols" : "characters";
	const placeholders = spec?.placeholders ?? [];

	return (
		<div className="grid gap-5">
			<LineField
				help={`${length} of ${max} ${unit}. ${helpFor(kind)}`}
				kind={kind}
				problem={problem ? textProblemText(kind, problem, text) : null}
				setLine={setLine}
				value={line}
			>
				{spec?.kind === "divider" ? (
					<SymbolPicker full={length >= max} line={line} setLine={setLine} />
				) : null}
				{placeholders.length > 0 ? (
					<div className="flex flex-wrap gap-1">
						{placeholders.map((name) => (
							<Button
								disabled={line.includes(`{${name}}`)}
								key={name}
								onClick={() => setLine(withPlaceholder(line, name))}
								size="sm"
								type="button"
								variant="secondary"
							>
								Add {`{${name}}`}
							</Button>
						))}
					</div>
				) : null}
			</LineField>
			{kind.fixedColor ? (
				<p className="text-muted-foreground text-sm">
					The game always draws it in white on its own red bubble, so there is
					no colour to pick.
				</p>
			) : (
				<ColorField
					label="Colour"
					onChange={(textColor) => update({ textColor })}
					swatches={TEXT_SWATCHES}
					value={state.textColor}
				/>
			)}
		</div>
	);
}

/**
 * A Title or a Building Title: its words, and their colour. A Title also
 * takes a gradient that flows through the letters or pulses, with the same
 * editor as the Custom Paint Can.
 */
export function TitleEditor({ kind, state, update }: EditorProps) {
	const line = lineOf(state);
	const text = normalizeItemText(line);
	const problem = text ? titleProblem(kind, text) : null;
	const colorProblem = titleColorProblem(state, kind);
	return (
		<div className="grid gap-5">
			<LineField
				help={`${textLength(text)} of ${kind.title?.maxLength ?? 0} characters. The item is named after it.`}
				kind={kind}
				problem={problem ? titleProblemText(kind, problem) : null}
				setLine={(next) =>
					update({ texts: { ...state.texts, [kind.id]: next } })
				}
				value={line}
			/>
			<div className="grid gap-2">
				{kind.title?.gradient ? (
					<>
						<span className="font-medium text-sm">Colour</span>
						<CustomPaintEditor
							onChange={(titleSpec) => update({ titleSpec })}
							value={state.titleSpec}
						/>
					</>
				) : (
					<ColorField
						label="Colour"
						onChange={(textColor) => update({ textColor })}
						swatches={TEXT_SWATCHES}
						value={kindColor(state, kind)}
						warn={false}
					/>
				)}
				{colorProblem ? (
					<p className="text-destructive text-xs" role="alert">
						{colorProblem}
					</p>
				) : null}
			</div>
		</div>
	);
}

/** Paint Can: the one colour or the gradient in it. */
export function PaintEditor({ state, update }: EditorProps) {
	return (
		<div className="grid gap-2">
			<span className="font-medium text-sm">Paint</span>
			<CustomPaintEditor
				onChange={(paintSpec) => update({ paintSpec })}
				value={state.paintSpec}
			/>
		</div>
	);
}

/** Death Ragdoll: one of the looks the game can give a dead body. */
export function RagdollEditor({ state, update }: EditorProps) {
	return (
		<fieldset>
			<legend className="mb-2 font-medium text-sm">How the body looks</legend>
			<div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
				{DEATH_RAGDOLL_LOOK_KEYS.map((look) => (
					<button
						aria-pressed={look === state.look}
						className={cn(
							"flex flex-col items-center gap-1.5 rounded-lg p-2 text-center text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring",
							look === state.look
								? "bg-brand font-semibold text-brand-foreground"
								: "bg-tint hover:bg-tint-strong"
						)}
						key={look}
						onClick={() => update({ look })}
						type="button"
					>
						<RagdollPicture
							className="size-16 object-contain"
							lazy
							look={look}
							size={64}
						/>
						{DEATH_RAGDOLL_LOOKS[look]}
					</button>
				))}
			</div>
		</fieldset>
	);
}

/** Name Dye: the name's colour on each team. */
export function NameDyeEditor({ state, update }: EditorProps) {
	return (
		<div className="grid gap-5 sm:grid-cols-2">
			<ColorField
				label="On RED"
				onChange={(dyeRed) => update({ dyeRed })}
				value={state.dyeRed}
			/>
			<ColorField
				label="On BLU"
				onChange={(dyeBlu) => update({ dyeBlu })}
				value={state.dyeBlu}
			/>
		</div>
	);
}

/** Chat Dye: the colour of what the player types. */
export function ChatDyeEditor({ state, update }: EditorProps) {
	return (
		<ColorField
			label="Chat colour"
			onChange={(color) => update({ color })}
			value={state.color}
		/>
	);
}
