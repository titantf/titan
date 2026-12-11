"use client";

import { DIVIDER_SYMBOLS } from "@hype/contracts/item-effects";
import { normalizeItemText, textLength } from "@hype/contracts/item-text-rules";
import type { DesignerKind } from "@hype/contracts/workshop-designer";
import { textProblem, textProblemText } from "@hype/contracts/workshop-text";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

import { ColorField } from "./color-field";
import type { DesignState } from "./designer-state";
import { lineOf } from "./designer-state";
import { PaletteField } from "./palette-field";

type Update = (patch: Partial<DesignState>) => void;

interface EditorProps {
	kind: DesignerKind;
	state: DesignState;
	update: Update;
}

/** What to type, per text kind. */
const LINE_LABEL: Partial<Record<DesignerKind["id"], string>> = {
	"dead-tag": "Your tag",
	"death-card": "Your quote",
	"hud-title": "Title",
	"join-message": "Join line",
	"join-team-message": "Team line",
	"leave-message": "Leave line",
	"prefix-divider": "Divider",
	"spectator-tag": "Your tag",
};

const LINE_PLACEHOLDER: Partial<Record<DesignerKind["id"], string>> = {
	"death-card": "You got lucky.",
	"hud-title": "Rocket Jumper",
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
					{symbol}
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

/**
 * One line of plain text and its colour (the eight text kinds), checked
 * with the game's own rules as the player types.
 */
export function TextKindEditor({ kind, state, update }: EditorProps) {
	const id = useId();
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
					value={line}
				/>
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
				<p
					className={cn(
						"text-xs tabular-nums",
						problem ? "text-destructive" : "text-muted-foreground"
					)}
					id={`${id}-help`}
					role={problem ? "alert" : undefined}
				>
					{problem
						? textProblemText(kind, problem, text)
						: `${length} of ${max} ${unit}. ${helpFor(kind)}`}
				</p>
			</div>
			<PaletteField
				label="Colour"
				onChange={(textColor) => update({ textColor })}
				value={state.textColor}
			/>
		</div>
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
