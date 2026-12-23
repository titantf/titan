"use client";

import { stepPick } from "@hype/contracts/mentions";
import { Input } from "@hype/ui/components/input";
import {
	type ComponentProps,
	type KeyboardEvent,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { isComposing, isSubmitEnter } from "@/lib/keys";

import { useRconSuggestions } from "./rcon-queries";
import { applySuggestion, type Suggestion, suggestRcon } from "./suggest";
import { SuggestionList, suggestionId } from "./suggestion-list";

const ARROWS: Partial<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };
const NONE = -1;

/** The next row for an arrow key; from none it goes to the first or the last. */
function nextRow(active: number, count: number, step: number): number {
	if (active === NONE) {
		return step > 0 ? 0 : count - 1;
	}
	return stepPick(active, count, step);
}

/**
 * The console box of Servers > RCON and a machine's Console tab
 * (titantf/titan#1477). It suggests commands, settings and their values for
 * the chosen server. Nothing is chosen until an arrow key or the pointer
 * chooses it, so Enter runs what is typed; Tab takes the first match, Enter
 * or Tab the chosen one, and Esc closes the list.
 */
export function CommandInput({
	accepts,
	onValueChange,
	serverId,
	value,
	...props
}: Omit<ComponentProps<typeof Input>, "onChange" | "ref" | "type" | "value"> & {
	/** Leaves out commands this box does not run. */
	accepts?: (name: string) => boolean;
	onValueChange: (value: string) => void;
	/** "" while no server is chosen: then nothing is suggested. */
	serverId: string;
	value: string;
}) {
	const listId = useId();
	const usageId = useId();
	const box = useRef<HTMLInputElement>(null);
	const [caret, setCaret] = useState(0);
	const [focused, setFocused] = useState(false);
	// Closed by Esc or by running the line; typing opens it again.
	const [closed, setClosed] = useState(false);
	const [composing, setComposing] = useState(false);
	const [picked, setPicked] = useState({ at: NONE, line: "" });
	/** Where the caret goes once a suggestion is in the box. */
	const caretNext = useRef<number | null>(null);
	const { catalog, context } = useRconSuggestions(serverId);
	const known = useMemo(
		() =>
			accepts
				? {
						...catalog,
						entries: catalog.entries.filter((entry) => accepts(entry.name)),
					}
				: catalog,
		[accepts, catalog]
	);
	const open = focused && !closed && !composing && serverId !== "";
	const found = useMemo(
		() =>
			open
				? suggestRcon(value, Math.min(caret, value.length), known, context)
				: null,
		[caret, context, known, open, value]
	);
	const items = found?.items ?? [];
	const shown = found !== null && (items.length > 0 || found.usage !== null);
	const active =
		picked.line === value ? Math.min(picked.at, items.length - 1) : NONE;

	useLayoutEffect(() => {
		if (caretNext.current !== null && box.current) {
			box.current.setSelectionRange(caretNext.current, caretNext.current);
			caretNext.current = null;
		}
	});
	useEffect(() => {
		if (active !== NONE) {
			document
				.getElementById(suggestionId(listId, active))
				?.scrollIntoView({ block: "nearest" });
		}
	}, [active, listId]);

	const pick = (item: Suggestion) => {
		const next = applySuggestion(value, item);
		caretNext.current = next.caret;
		setCaret(next.caret);
		setPicked({ at: NONE, line: next.line });
		// A whole earlier line is ready to run: nothing is left to suggest.
		setClosed(item.kind === "recent");
		onValueChange(next.line);
	};

	/** An arrow key moves in the list, or opens one that was closed. */
	const move = (step: number): boolean => {
		if (items.length > 0) {
			setPicked({ at: nextRow(active, items.length, step), line: value });
			return true;
		}
		setClosed(false);
		return closed;
	};
	/** Tab moves on to the button when it has nothing to complete. */
	const complete = (): boolean => {
		const item = items[active] ?? (found?.word ? items[0] : undefined);
		if (!item || applySuggestion(value, item).line === value) {
			return false;
		}
		pick(item);
		return true;
	};
	/** Enter puts in the chosen row; with none chosen the line runs. */
	const enter = (): boolean => {
		const item = items[active];
		if (item) {
			pick(item);
			return true;
		}
		setClosed(true);
		return false;
	};
	/** True when the key was for the list. */
	const answer = (event: KeyboardEvent<HTMLInputElement>): boolean => {
		const step = ARROWS[event.key];
		if (step !== undefined) {
			return !(event.altKey || event.shiftKey) && move(step);
		}
		if (isSubmitEnter(event)) {
			return enter();
		}
		if (event.key === "Tab") {
			return !event.shiftKey && complete();
		}
		if (event.key === "Escape" && shown) {
			setClosed(true);
			return true;
		}
		return false;
	};
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (!isComposing(event) && answer(event)) {
			// A dialog around the box does not see it either.
			event.preventDefault();
			event.stopPropagation();
		}
	};

	return (
		<>
			<Input
				autoCapitalize="off"
				autoComplete="off"
				autoCorrect="off"
				spellCheck={false}
				{...props}
				aria-activedescendant={
					shown && active !== NONE ? suggestionId(listId, active) : undefined
				}
				aria-autocomplete="list"
				aria-controls={shown ? listId : undefined}
				aria-describedby={found?.usage ? usageId : undefined}
				aria-expanded={shown}
				onBlur={() => setFocused(false)}
				onChange={(event) => {
					setCaret(event.target.selectionStart ?? event.target.value.length);
					setClosed(false);
					onValueChange(event.target.value);
				}}
				onCompositionEnd={() => setComposing(false)}
				onCompositionStart={() => setComposing(true)}
				onFocus={() => setFocused(true)}
				onKeyDown={onKeyDown}
				onSelect={(event) =>
					setCaret(event.currentTarget.selectionStart ?? value.length)
				}
				ref={box}
				role="combobox"
				value={value}
			/>
			{shown && found ? (
				<SuggestionList
					active={active}
					box={box}
					found={found}
					listId={listId}
					onHover={(at) => {
						if (at !== active) {
							setPicked({ at, line: value });
						}
					}}
					onPick={pick}
					usageId={usageId}
				/>
			) : null}
		</>
	);
}
