"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	BoldIcon,
	CodeIcon,
	ImageIcon,
	ItalicIcon,
	LinkIcon,
	ListIcon,
	QuoteIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";
import type { RichEditorHandle } from "@/components/core/rich-editor";
import { RichEditor } from "@/components/core/rich-editor";
import { Prose } from "@/components/site/prose";
import { SkeletonOf } from "@/components/site/skullet";
import { api } from "@/lib/api-client";
import { wantsPreview } from "@/lib/live-preview";

// The address popover (and its popover primitives) loads as its own chunk:
// the server renders it, so only client-side mounts show the empty slot.
const UrlPopover = dynamic(
	() =>
		import("@/components/core/rich-editor/url-popover").then(
			(m) => m.UrlPopover
		),
	{ loading: () => <span aria-hidden="true" className="inline-block size-6" /> }
);

const TOOLS = [
	{ icon: BoldIcon, label: "Bold", run: (e) => e.toggleMark("bold") },
	{ icon: ItalicIcon, label: "Italic", run: (e) => e.toggleMark("italic") },
	{ icon: LinkIcon, label: "Link", url: "link" },
	{ icon: ImageIcon, label: "Image", url: "image" },
	{ icon: CodeIcon, label: "Code", run: (e) => e.toggleMark("code") },
	{ icon: ListIcon, label: "List", run: (e) => e.toggleList("disc") },
	{ icon: QuoteIcon, label: "Quote", run: (e) => e.toggleQuote() },
] as const satisfies readonly {
	icon: typeof BoldIcon;
	label: string;
	run?: (editor: RichEditorHandle) => void;
	url?: "link" | "image";
}[];

const TOOL_CLASS = buttonVariants({ size: "icon-xs", variant: "ghost" });

/** Layout only: a short paragraph, the size of a typical first preview. */
const SAMPLE_PREVIEW = {
	html: "<p>A short comment that wraps onto a second line, the way most first previews do.</p>",
};

function useDebounced<T>(value: T, ms: number): T {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const id = setTimeout(() => setDebounced(value), ms);
		return () => clearTimeout(id);
	}, [value, ms]);
	return debounced;
}

/** Server-rendered (sanitised) Markdown preview. */
export function MarkdownPreview({ content }: { content: string }) {
	const debounced = useDebounced(content, 300);
	const preview = useQuery({
		enabled: debounced.trim().length > 0,
		queryFn: () =>
			api.post<{ html: string }>("/api/social/preview", { content: debounced }),
		// Keep the last preview up while the next one renders: no flicker.
		placeholderData: (previous) => previous,
		queryKey: ["social", "preview", debounced],
		staleTime: Number.POSITIVE_INFINITY,
	});
	if (!content.trim()) {
		return <p className="text-muted-foreground text-sm">Nothing to preview.</p>;
	}
	return (
		<SkeletonOf
			data={preview.data}
			label="Loading the preview"
			sample={SAMPLE_PREVIEW}
		>
			{(shown) => <Prose html={shown.html} />}
		</SkeletonOf>
	);
}

/**
 * The draft as it will look, under the text box. The editor already draws
 * its own formatting, so this shows only for what stays text in it, such as
 * emotes (`wantsPreview`).
 */
function LivePreview({ value }: { value: string }) {
	if (!wantsPreview(value)) {
		return null;
	}
	return (
		<section
			aria-label="Preview"
			className="mt-2 rounded-xl bg-muted/60 px-3 py-2.5"
			data-live-preview=""
		>
			<p className="mb-1 font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
				Preview
			</p>
			<MarkdownPreview content={value} />
		</section>
	);
}

/**
 * The text box of posts and comments: a rich editor (bold shows as bold, a
 * list as a list) with a small toolbar. It reads and writes the same
 * Markdown as before.
 */
export function MarkdownEditor({
	value,
	onChange,
	placeholder,
	rows = 4,
	maxLength,
	className,
	autoFocus,
	id,
	minimal,
	actions,
	trailing,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	/** The least height of the box, in lines of text. */
	rows?: number;
	maxLength?: number;
	className?: string;
	autoFocus?: boolean;
	id?: string;
	/**
	 * Seamless mode: the text sits straight on its card with no box of its
	 * own, and the toolbar fades in only while the editor has focus.
	 */
	minimal?: boolean;
	/** Minimal mode only: buttons pinned to the right of the toolbar row. */
	actions?: ReactNode;
	/**
	 * Minimal mode only: a control that sits beside the text in one row (the
	 * round send arrow of a chat composer). With it there is no tools row.
	 */
	trailing?: ReactNode;
}) {
	const [editor, setEditor] = useState<RichEditorHandle | null>(null);
	// A tool that asks for an address is open: the toolbar must stay.
	const [asking, setAsking] = useState(false);
	const over = maxLength !== undefined && value.length > maxLength;

	const toolButtons = TOOLS.map((tool) =>
		"url" in tool ? (
			<UrlPopover
				action={tool.url === "link" ? "Add link" : "Add image"}
				key={tool.label}
				label={tool.url === "link" ? "Link address" : "Image address"}
				onOpenChange={setAsking}
				onPick={(url) =>
					tool.url === "link"
						? editor?.insertLink(url)
						: editor?.insertImage(url)
				}
				trigger={
					<button
						aria-label={tool.label}
						className={TOOL_CLASS}
						title={tool.label}
						type="button"
					/>
				}
			>
				<tool.icon />
			</UrlPopover>
		) : (
			<Button
				aria-label={tool.label}
				key={tool.label}
				onClick={() => editor && tool.run(editor)}
				// Keep the caret in the text: a press must not blur the editor
				// (and, in minimal mode, fold the toolbar mid-click).
				onMouseDown={(e) => e.preventDefault()}
				size="icon-xs"
				title={tool.label}
				type="button"
				variant="ghost"
			>
				<tool.icon />
			</Button>
		)
	);

	const counter = (className_: string) => (
		<span
			className={cn(
				"tabular-nums",
				over ? "font-semibold text-destructive" : "text-muted-foreground",
				className_
			)}
		>
			{value.length}/{maxLength}
		</span>
	);

	if (minimal && trailing) {
		// Chat composer: one filled pill, the text grows upward and the send
		// control rides at its bottom right. No tools row, as on a phone keyboard.
		return (
			<div className={cn("min-w-0", className)}>
				<div className="flex items-end gap-2">
					<RichEditor
						aria-invalid={over || undefined}
						autoFocus={autoFocus}
						className="max-h-40 min-w-0 flex-1 overflow-y-auto py-1.5 text-base leading-6"
						id={id}
						onChange={onChange}
						onReady={setEditor}
						placeholder={placeholder}
						value={value}
					/>
					{maxLength && value.length >= maxLength * 0.8
						? counter("mb-2.5 shrink-0 text-[11px]")
						: null}
					{trailing}
				</div>
				<LivePreview value={value} />
			</div>
		);
	}

	if (minimal) {
		// The row stays open while there is text so Post is always reachable;
		// the tools inside it only show while the editor has focus.
		const rowOpen = value.length > 0 || asking;
		return (
			<div className={cn("group/editor", className)}>
				<RichEditor
					aria-invalid={over || undefined}
					autoFocus={autoFocus}
					className="py-2 text-[15px] leading-6"
					id={id}
					onChange={onChange}
					onReady={setEditor}
					placeholder={placeholder}
					value={value}
				/>
				<LivePreview value={value} />
				<div
					className={cn(
						"grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
						rowOpen
							? "grid-rows-[1fr]"
							: "grid-rows-[0fr] group-focus-within/editor:grid-rows-[1fr]"
					)}
				>
					<div className="-mx-1 min-h-0 overflow-hidden px-1">
						<div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-2 pb-0.5">
							<div
								className={cn(
									// Out of the layout when idle, so a narrow card has no empty
									// row; fades in on focus and out again on blur.
									"min-w-0 flex-[1_1_16rem] items-center gap-1 transition-[opacity,display] transition-discrete duration-200 ease-out motion-reduce:transition-none",
									asking
										? "flex opacity-100"
										: "hidden opacity-0 group-focus-within/editor:flex group-focus-within/editor:opacity-100 group-focus-within/editor:starting:opacity-0"
								)}
							>
								<div className="-ml-1.5 flex min-w-0 items-center overflow-x-auto [scrollbar-width:none]">
									{toolButtons}
								</div>
							</div>
							<div className="ml-auto flex shrink-0 items-center gap-2">
								{/* Only worth showing once the limit is in sight. */}
								{maxLength && value.length >= maxLength * 0.8
									? counter("text-[11px]")
									: null}
								{actions}
							</div>
						</div>
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className={cn("space-y-2", className)}>
			<div className="-ml-1.5 flex min-w-0 items-center overflow-x-auto [scrollbar-width:none]">
				{toolButtons}
			</div>
			<div
				// The least height, in lines, as `rows` gave a textarea.
				style={
					{ "--editor-min": `calc(${rows} * 1.5rem + 1rem)` } as CSSProperties
				}
			>
				<RichEditor
					aria-invalid={over || undefined}
					autoFocus={autoFocus}
					// The same box as a Textarea.
					className="min-h-(--editor-min) w-full rounded-lg border border-transparent bg-input px-2.5 py-2 text-base leading-6 transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40"
					id={id}
					onChange={onChange}
					onReady={setEditor}
					placeholder={placeholder}
					value={value}
				/>
			</div>
			{maxLength ? (
				<p className="-mt-1 text-right">{counter("text-[10px]")}</p>
			) : null}
			<LivePreview value={value} />
		</div>
	);
}
