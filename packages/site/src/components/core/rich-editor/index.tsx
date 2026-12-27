"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	type ComponentType,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

import { proseClassName } from "@/components/site/prose-class";
import { picturesOf } from "@/lib/media-upload";

import type { RichEditorHandle, RichEditorProps } from "./types";
import { type EditorCall, waitingHandle } from "./waiting-handle";

export type { RichEditorHandle, RichEditorProps } from "./types";

const TRAILING_SPACE = /\s+$/;

const hasFiles = ({ types }: DataTransfer) => types.includes("Files");

/** The height of the text, where the browser does not do it (`field-sizing`). */
function fitText(box: HTMLTextAreaElement) {
	if (CSS.supports("field-sizing", "content")) {
		return;
	}
	box.style.height = "auto";
	box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
}

/** Gives the editor `box` the focus, with the caret after its last letter. */
function focusEnd(box: HTMLElement) {
	box.focus({ preventScroll: true });
	const range = document.createRange();
	range.selectNodeContents(box);
	range.collapse(false);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

/**
 * The rich text box of the composers. The editor is a large piece of code, and
 * most visitors of a page with a composer only read. So the box starts as a
 * plain text box with the same look, and the editor loads when somebody points
 * at it, goes into it or has a draft in it (#2532). It then takes the place of
 * the plain box in one frame, with the text, the focus and the phone keyboard
 * as they are. If it cannot load, the plain box goes on working.
 */
export function RichEditor({
	className,
	typography,
	onReady,
	...props
}: RichEditorProps) {
	const { autoFocus, onChange, onPictures, placeholder, value } = props;
	const [Editor, setEditor] = useState<ComponentType<RichEditorProps> | null>(
		null
	);
	const [ready, setReady] = useState(false);
	const [wanted, setWanted] = useState(Boolean(autoFocus || value));
	const [focused, setFocused] = useState(false);
	// A keyboard is building a word: the box under it stays as it is.
	const [composing, setComposing] = useState(false);
	const box = useRef<HTMLTextAreaElement>(null);
	const calls = useRef<EditorCall[]>([]);
	const latest = useRef({ onChange, onReady, value });
	latest.current = { onChange, onReady, value };

	const want = useCallback(() => setWanted(true), []);

	useEffect(() => {
		if (!wanted || Editor) {
			return;
		}
		let stopped = false;
		import("./rich-editor").then(
			(module) => {
				if (!stopped) {
					setEditor(() => module.RichEditor);
				}
			},
			() => {
				// The next letter or press tries again.
				if (!stopped) {
					setWanted(false);
				}
			}
		);
		return () => {
			stopped = true;
		};
	}, [wanted, Editor]);

	const filled = value !== "";
	useEffect(() => {
		if (filled) {
			setWanted(true);
		}
	}, [filled]);

	useEffect(() => {
		// Typed or tapped before the page's code was there.
		const typed = box.current?.value;
		if (typed && latest.current.value === "") {
			latest.current.onChange(typed);
		}
		if (box.current && document.activeElement === box.current) {
			setFocused(true);
			setWanted(true);
		}
		// A toolbar outside the box works from the start.
		latest.current.onReady?.(
			waitingHandle((call) => {
				calls.current.push(call);
				box.current?.focus();
				setWanted(true);
			})
		);
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: the height follows the text
	useLayoutEffect(() => {
		if (box.current) {
			fitText(box.current);
		}
	}, [value]);

	const handleReady = useCallback((handle: RichEditorHandle) => {
		const plain = box.current;
		if (plain) {
			const editable = plain.parentElement?.querySelector<HTMLElement>(
				'[data-slot="rich-editor"][contenteditable]'
			);
			if (editable && document.activeElement === plain) {
				focusEnd(editable);
				// The editor reads the text as Markdown, which drops the space
				// after the last word.
				const space = TRAILING_SPACE.exec(latest.current.value)?.[0];
				if (space) {
					handle.insertText(space);
				}
			}
			for (const call of calls.current.splice(0)) {
				call(handle);
			}
		}
		setReady(true);
		latest.current.onReady?.(handle);
	}, []);

	return (
		<>
			{ready ? null : (
				<textarea
					aria-describedby={props["aria-describedby"]}
					aria-invalid={props["aria-invalid"]}
					// A Label names the box by its id.
					aria-label={
						props["aria-label"] ??
						(props.id ? undefined : (placeholder ?? "Message"))
					}
					autoFocus={autoFocus}
					className={cn(
						typography ?? proseClassName("sm"),
						"field-sizing-content block w-full resize-none whitespace-pre-wrap bg-transparent outline-none placeholder:truncate placeholder:text-muted-foreground",
						className
					)}
					data-slot="rich-editor"
					id={props.id}
					onBlur={() => {
						setFocused(false);
						setComposing(false);
					}}
					onChange={(event) => {
						want();
						onChange(event.target.value);
					}}
					onCompositionEnd={() => setComposing(false)}
					onCompositionStart={() => setComposing(true)}
					onDragOver={(event) => {
						// The browser would open the file.
						if (hasFiles(event.dataTransfer)) {
							event.preventDefault();
							want();
						}
					}}
					onDrop={(event) => {
						if (hasFiles(event.dataTransfer)) {
							event.preventDefault();
							const files = picturesOf(event.dataTransfer);
							if (files.length > 0) {
								onPictures?.(files);
							}
						}
					}}
					onFocus={() => {
						setFocused(true);
						want();
					}}
					onPaste={(event) => {
						const files = picturesOf(event.clipboardData);
						if (onPictures && files.length > 0) {
							event.preventDefault();
							onPictures(files);
						}
					}}
					onPointerEnter={want}
					placeholder={placeholder}
					ref={box}
					rows={1}
					value={value}
				/>
			)}
			{Editor && (ready || !composing) ? (
				<Editor
					{...props}
					autoFocus={autoFocus || focused}
					className={className}
					onReady={handleReady}
					typography={typography}
				/>
			) : null}
		</>
	);
}
