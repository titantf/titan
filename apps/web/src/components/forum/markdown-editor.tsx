"use client";

import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	type CSSProperties,
	type KeyboardEvent,
	type ReactNode,
	useState,
} from "react";
import {
	RichEditor,
	type RichEditorHandle,
} from "@/components/core/rich-editor";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";
import { wantsPreview } from "@/lib/live-preview";

import { ForumMarkdown, forumMarkdownClassName } from "./forum-markdown";
import { LINK_TOOL, MarkdownToolbar } from "./markdown-toolbar";

/** Ctrl or ⌘ with these keys, in the text: the hotbar's marks (#415). */
const MARK_KEYS = { b: "bold", e: "code", i: "italic" } as const;

/**
 * Ctrl or ⌘ + B, I and E toggle bold, italic and inline code; + K opens the
 * hotbar's link box (and not the site search, which has ⌘K elsewhere). Only
 * keys typed in the text count: a popover's field is drawn in a portal, and
 * its keys pass through here too.
 */
function formatKeys(editor: RichEditorHandle | null) {
	return (event: KeyboardEvent<HTMLDivElement>) => {
		const mod = event.ctrlKey || event.metaKey;
		if (
			!mod ||
			event.altKey ||
			event.shiftKey ||
			event.nativeEvent.isComposing ||
			!(event.target instanceof Element) ||
			!event.target.closest("[data-slot=rich-editor]")
		) {
			return;
		}
		const key = event.key.toLowerCase();
		if (key in MARK_KEYS) {
			editor?.toggleMark(MARK_KEYS[key as keyof typeof MARK_KEYS]);
		} else if (key === "k") {
			const link = event.currentTarget.querySelector(`[${LINK_TOOL}]`);
			if (link instanceof HTMLElement) {
				link.click();
			}
		} else {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
	};
}

/**
 * The look of a forum post while typing. Paragraphs are drawn as <div> in
 * the editor: give them the gap of a posted paragraph, and list items none.
 */
const FORUM_TYPOGRAPHY = cn(
	forumMarkdownClassName,
	"[&_.slate-p:has(>ul,>ol)]:my-0 [&_.slate-p]:my-1.5",
	// A code block is lines in a <pre> here, with no <code> to carry the look.
	"[&_pre]:font-mono [&_pre]:text-[0.85em]"
);

/** Live preview through the server formatter (legacy preview_format.php). */
export function MarkdownPreview({
	content,
	className,
}: {
	content: string;
	className?: string;
}) {
	const debounced = useDebouncedValue(content, 400);
	const { data, error, isFetching } = useQuery({
		enabled: debounced.trim().length > 0,
		placeholderData: (prev) => prev,
		queryFn: () =>
			api.post<{ html: string }>("/api/forum/preview", { content: debounced }),
		queryKey: ["forum", "preview", debounced],
		staleTime: 60_000,
	});
	if (!content.trim()) {
		return (
			<p className={cn("text-muted-foreground text-sm", className)}>
				Nothing to preview.
			</p>
		);
	}
	return (
		<div className={cn(isFetching && "opacity-70", className)}>
			{error && !data ? (
				<p className="text-destructive text-sm">
					Couldn't render the preview. Keep typing to retry.
				</p>
			) : null}
			<ForumMarkdown html={data?.html ?? ""} />
		</div>
	);
}

/** The length counter, shown from 80% of `maxLength` on. */
function LengthCounter({
	length,
	maxLength,
}: {
	length: number;
	maxLength: number;
}) {
	return (
		<span
			className={cn(
				"text-[11px] tabular-nums",
				length > maxLength
					? "font-semibold text-destructive"
					: "text-muted-foreground"
			)}
		>
			{length.toLocaleString("en-US")}/{maxLength.toLocaleString("en-US")}
		</span>
	);
}

/**
 * The forum's text box: a rich editor (a heading shows as a heading, a list
 * as a list) under the legacy hotbar (load_markdown.php, see
 * markdown-toolbar.tsx). It reads and writes the same Markdown as before.
 * The forum's own tags, embeds and emotes stay text while typing, so a
 * preview shows under the editor once the draft has one (`wantsPreview`).
 */
export function MarkdownEditor({
	value,
	onChange,
	placeholder,
	minRows = 6,
	autoFocus,
	id,
	maxLength = 30_000,
	invalid,
	describedBy,
	"aria-label": ariaLabel,
	minimal,
	actions,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	minRows?: number;
	autoFocus?: boolean;
	id?: string;
	maxLength?: number;
	/** Inline validation state (see `useFormErrors`). */
	invalid?: boolean;
	describedBy?: string;
	/** Name of the text box when no external Label (htmlFor = id) names it. */
	"aria-label"?: string;
	/**
	 * The Home composer's seamless mode (as in social/markdown-editor): the
	 * text sits straight on its card, and the hotbar folds open only while
	 * the editor has focus or there is a draft. `minRows` is ignored.
	 */
	minimal?: boolean;
	/** Minimal mode only: buttons pinned to the right of the hotbar row. */
	actions?: ReactNode;
}) {
	const [editor, setEditor] = useState<RichEditorHandle | null>(null);
	const over = value.length > maxLength;
	const counter =
		value.length >= maxLength * 0.8 ? (
			<LengthCounter length={value.length} maxLength={maxLength} />
		) : null;
	const preview = wantsPreview(value) ? (
		<section
			aria-label="Preview"
			className={
				minimal
					? "mt-2 rounded-xl bg-background/60 px-3 py-2.5"
					: "bg-foreground/5 px-3 pt-2 pb-3"
			}
			data-live-preview=""
		>
			<p className="mb-1 font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
				Preview
			</p>
			<MarkdownPreview content={value} />
		</section>
	) : null;
	const editorProps = {
		"aria-describedby": describedBy,
		"aria-invalid": invalid || over || undefined,
		"aria-label": ariaLabel,
		autoFocus,
		id,
		onChange,
		onReady: setEditor,
		pages: true,
		placeholder,
		typography: FORUM_TYPOGRAPHY,
		value,
	};
	const toolbar = <MarkdownToolbar editor={editor} />;
	// Capture: the editor's own key handling must not see these keys too.
	const onKeyDownCapture = formatKeys(editor);

	if (minimal) {
		// While a hotbar menu or picker is open, focus sits in its popup, so
		// its trigger's aria-expanded keeps the row open instead.
		return (
			<div
				className="group/editor [&_:not(pre)>code]:bg-background/60! [&_pre]:bg-background/60!"
				data-invalid={invalid || over ? "" : undefined}
				data-slot="editor-box"
				onKeyDownCapture={onKeyDownCapture}
			>
				<RichEditor {...editorProps} className="py-2 text-[15px] leading-6" />
				{preview}
				<div
					className={cn(
						"grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
						value.length > 0
							? "grid-rows-[1fr]"
							: "grid-rows-[0fr] group-focus-within/editor:grid-rows-[1fr] group-has-[[aria-expanded=true]]/editor:grid-rows-[1fr]"
					)}
				>
					<div className="-mx-2.5 min-h-0 overflow-hidden px-2.5">
						{/* Phones: room for the 40px tap areas of the actions. */}
						<div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-2 pb-0.5 max-md:gap-y-2 max-md:pb-2">
							<div className="hidden min-w-0 flex-[1_1_16rem] items-center opacity-0 transition-[opacity,display] transition-discrete duration-200 ease-out group-focus-within/editor:flex group-focus-within/editor:opacity-100 group-focus-within/editor:starting:opacity-0 group-has-[[aria-expanded=true]]/editor:flex group-has-[[aria-expanded=true]]/editor:opacity-100 motion-reduce:transition-none">
								<div className="-my-1 -ml-2.5 flex min-w-0 items-center overflow-x-auto p-1 [scrollbar-width:none] [&>[role=toolbar]]:flex-nowrap">
									{toolbar}
								</div>
							</div>
							<div className="ml-auto flex shrink-0 items-center gap-2">
								{counter}
								{actions}
							</div>
						</div>
					</div>
				</div>
			</div>
		);
	}

	// Code sits on the text box fill here, so it takes the page colour.
	return (
		<div
			// An invalid box wears the red ring of an invalid field and shakes
			// once with it (`motion-shake` in the UI package's motion.css).
			className="overflow-hidden rounded-lg bg-input not-data-invalid:focus-within:ring-2 not-data-invalid:focus-within:ring-ring data-invalid:ring-3 data-invalid:ring-destructive/30 dark:data-invalid:ring-destructive/50 [&_:not(pre)>code]:bg-background/60! [&_pre]:bg-background/60!"
			data-invalid={invalid || over ? "" : undefined}
			data-slot="editor-box"
			onKeyDownCapture={onKeyDownCapture}
		>
			<div className="flex flex-wrap items-center gap-0.5 bg-foreground/5 px-1.5 py-1">
				{toolbar}
			</div>
			<div
				// The least height, in lines, as `minRows` gave the textarea.
				style={
					{
						"--editor-min": `calc(${minRows} * 1.5rem + 1rem)`,
					} as CSSProperties
				}
			>
				<RichEditor
					{...editorProps}
					className="min-h-(--editor-min) px-3 py-2 leading-6"
				/>
			</div>
			{counter ? <p className="px-3 pb-1.5 text-right">{counter}</p> : null}
			{preview}
		</div>
	);
}
