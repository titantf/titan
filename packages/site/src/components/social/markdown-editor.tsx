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
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";

import {
	RichEditor,
	type RichEditorHandle,
} from "@/components/core/rich-editor";
import { SkeletonOf } from "@/components/site/skullet";
import { PostBody } from "@/components/social/photo-stack/post-body";
import { api } from "@/lib/api-client";
import { wantsPreview } from "@/lib/live-preview";

import {
	EditorStage,
	type EditorStageParts,
	keepFocus,
	ONE_LINE_PROMPT,
} from "./editor-stage";
import { ChatEmoteTool, EmoteTool } from "./emote-tool";
import { ChatGifTool, GifTool, type OnGif } from "./gif-tool";
import { ChatItemTool, RowItemTool } from "./item-tool";

// The link and picture popovers (and their popover primitives) load as their
// own chunks: the server renders them, so only client-side mounts show the
// empty slot.
const emptySlot = () => (
	<span aria-hidden="true" className="inline-block size-6" />
);
const UrlPopover = dynamic(
	() =>
		import("@/components/core/rich-editor/url-popover").then(
			(m) => m.UrlPopover
		),
	{ loading: emptySlot }
);
const PicturePopover = dynamic(
	() =>
		import("@/components/core/rich-editor/picture-popover").then(
			(m) => m.PicturePopover
		),
	{ loading: emptySlot }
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

const TOOL_CLASS = {
	"icon-sm": buttonVariants({ size: "icon-sm", variant: "ghost" }),
	"icon-xs": buttonVariants({ size: "icon-xs", variant: "ghost" }),
};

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

/**
 * Which server formatter draws the text once saved: `post` is the site's
 * Markdown (posts, comments, help, events, workshop); `rich` adds mentions
 * and the legacy tags, as profile biographies use.
 */
export type MarkdownFlavor = "post" | "rich";

const PREVIEW_PATH: Record<MarkdownFlavor, string> = {
	post: "/api/social/preview",
	rich: "/api/core/format/preview",
};

/** Server-rendered (sanitised) Markdown preview. */
export function MarkdownPreview({
	content,
	flavor = "post",
}: {
	content: string;
	flavor?: MarkdownFlavor;
}) {
	const debounced = useDebounced(content, 300);
	const preview = useQuery({
		enabled: debounced.trim().length > 0,
		queryFn: () =>
			api.post<{ html: string }>(PREVIEW_PATH[flavor], { content: debounced }),
		// Keep the last preview up while the next one renders: no flicker.
		placeholderData: (previous) => previous,
		queryKey: ["markdown-preview", flavor, debounced],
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
			{(shown) => <PostBody html={shown.html} />}
		</SkeletonOf>
	);
}

/**
 * The draft as it will look, under the text box. The editor already draws
 * its own formatting, so this shows only for what stays text in it, such as
 * emotes (`wantsPreview`).
 */
function LivePreview({
	value,
	flavor,
}: {
	value: string;
	flavor: MarkdownFlavor;
}) {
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
			<MarkdownPreview content={value} flavor={flavor} />
		</section>
	);
}

/**
 * The site's one Markdown text box (posts, comments, biographies, tickets,
 * events, workshop): a rich editor (bold shows as bold, a list as a list)
 * with a small toolbar, so there is no separate Write / Preview step. It
 * reads and writes the same Markdown as before.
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
	"aria-label": ariaLabel,
	invalid,
	describedBy,
	flavor = "post",
	minimal,
	actions,
	trailing,
	pictures,
	onPictures,
	onGif,
	items = false,
	keepOpen = false,
	stage,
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
	/** Name of the text box when no external Label (htmlFor = id) names it. */
	"aria-label"?: string;
	/** Inline validation state (see `useFormErrors`). */
	invalid?: boolean;
	describedBy?: string;
	/** The formatter the saved text goes through, for the preview. */
	flavor?: MarkdownFlavor;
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
	/** Minimal mode only: the draft's pictures, shown by the text. */
	pictures?: ReactNode;
	/**
	 * Takes picked, pasted and dropped pictures for `pictures`. Without it they
	 * are uploaded and put in the text.
	 */
	onPictures?: (files: File[]) => void;
	/** Takes a GIF for `pictures`. Without it: no GIF tool. */
	onGif?: OnGif;
	/** Item and page tools: this text shows them as cards (#1429, #1757). */
	items?: boolean;
	/**
	 * Minimal mode only: a panel opened from `actions` (post options) has the
	 * focus, so the row stays open though the editor lost it.
	 */
	keepOpen?: boolean;
	/** Minimal mode only: the editor is the whole of a window (#1552). */
	stage?: EditorStageParts;
}) {
	const [editor, setEditor] = useState<RichEditorHandle | null>(null);
	// A tool that asks for an address is open: the toolbar must stay.
	const [askingTool, setAsking] = useState(false);
	const asking = askingTool || keepOpen;
	const over = maxLength !== undefined && value.length > maxLength;
	const editorProps = {
		"aria-describedby": describedBy,
		"aria-invalid": invalid || over || undefined,
		"aria-label": ariaLabel,
		autoFocus,
		id,
		onChange,
		onPictures,
		onReady: setEditor,
		pages: items,
		placeholder,
		value,
	};
	const livePreview = <LivePreview flavor={flavor} value={value} />;
	const toolSize = stage ? "icon-sm" : "icon-xs";

	const toolButtons = TOOLS.map((tool) => {
		if (!("url" in tool)) {
			return (
				<Button
					aria-label={tool.label}
					key={tool.label}
					onClick={() => editor && tool.run(editor)}
					// Keep the caret in the text: a press must not blur the editor
					// (and, in minimal mode, fold the toolbar mid-click).
					onMouseDown={(e) => e.preventDefault()}
					size={toolSize}
					title={tool.label}
					type="button"
					variant="ghost"
				>
					<tool.icon />
				</Button>
			);
		}
		const trigger = (
			<button
				aria-label={tool.label}
				className={TOOL_CLASS[toolSize]}
				key={tool.label}
				title={tool.label}
				type="button"
			/>
		);
		return tool.url === "link" ? (
			<UrlPopover
				action="Add link"
				key={tool.label}
				label="Link address"
				onOpenChange={setAsking}
				onPick={(url) => editor?.insertLink(url)}
				trigger={trigger}
			>
				<tool.icon />
			</UrlPopover>
		) : (
			<PicturePopover
				key={tool.label}
				onFiles={onPictures}
				onOpenChange={setAsking}
				onPick={(url) => editor?.insertImage(url)}
				trigger={trigger}
			>
				<tool.icon />
			</PicturePopover>
		);
	});

	const tools = (
		<>
			{toolButtons}
			<GifTool
				className={TOOL_CLASS[toolSize]}
				onOpenChange={setAsking}
				onPick={onGif}
			/>
			<EmoteTool
				className={TOOL_CLASS[toolSize]}
				onInsert={(text) => editor?.insertText(text)}
				onOpenChange={setAsking}
			/>
			<RowItemTool
				className={TOOL_CLASS[toolSize]}
				editor={editor}
				onOpenChange={setAsking}
				show={items}
			/>
		</>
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

	/** Only worth showing once the limit is in sight. */
	const nearLimit = (className_: string) =>
		value.length >= (maxLength ?? Number.POSITIVE_INFINITY) * 0.8
			? counter(className_)
			: null;

	if (minimal && trailing) {
		// Chat composer: one filled pill, the text grows upward and the send
		// control rides at its bottom right. No tools row, as on a phone keyboard.
		return (
			<div className={cn("min-w-0", className)}>
				{pictures}
				<div className="flex items-end gap-2">
					{onPictures ? (
						<PicturePopover
							onFiles={onPictures}
							onPick={(url) => editor?.insertImage(url)}
							trigger={
								<button
									aria-label="Add a picture"
									className="relative mb-0.5 -ml-2.5 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none after:absolute after:-inset-1.5 focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/10"
									type="button"
								/>
							}
							uploadsOnly
						>
							<ImageIcon aria-hidden="true" className="size-5" />
						</PicturePopover>
					) : null}
					<ChatGifTool onPick={onGif} second={Boolean(onPictures)} />
					<ChatItemTool
						editor={editor}
						second={Boolean(onPictures)}
						show={items}
					/>
					<ChatEmoteTool editor={editor} second={Boolean(onPictures)} />
					<RichEditor
						{...editorProps}
						className="max-h-40 min-w-0 flex-1 overflow-y-auto py-1.5 text-base leading-6"
					/>
					{nearLimit("mb-2.5 shrink-0 text-[11px]")}
					{trailing}
				</div>
				{livePreview}
			</div>
		);
	}

	if (minimal && stage) {
		return (
			<EditorStage
				actions={actions}
				className={className}
				counter={nearLimit("text-[11px]")}
				stage={stage}
				tools={tools}
			>
				<RichEditor
					{...editorProps}
					className={cn(
						// 8px less on a phone: the row over it has them (editor-stage.tsx).
						"min-h-26 py-2 text-base leading-6 md:min-h-28",
						ONE_LINE_PROMPT
					)}
				/>
				{pictures}
				{livePreview}
			</EditorStage>
		);
	}

	if (minimal) {
		// The row stays open while there is text so Post is always reachable;
		// the tools inside it only show while the editor has focus.
		const rowOpen = value.length > 0 || asking || Boolean(pictures);
		const actionRow = (
			// biome-ignore lint/a11y/noNoninteractiveElementInteractions: it only keeps the focus where it is; the buttons inside do the work
			// biome-ignore lint/a11y/noStaticElementInteractions: same
			<div
				className="ml-auto flex shrink-0 items-center gap-2"
				onMouseDown={keepFocus}
			>
				{nearLimit("text-[11px]")}
				{actions}
			</div>
		);
		return (
			<div className={cn("group/editor", className)}>
				<RichEditor
					{...editorProps}
					className={cn("py-2 text-[15px] leading-6", ONE_LINE_PROMPT)}
				/>
				{pictures}
				{livePreview}
				<div
					className={cn(
						"grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
						rowOpen
							? "grid-rows-[1fr]"
							: "grid-rows-[0fr] group-focus-within/editor:grid-rows-[1fr]"
					)}
				>
					<div className="-mx-2.5 min-h-0 overflow-hidden px-2.5">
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
								<div className="-my-1 -ml-2.5 flex min-w-0 items-center overflow-x-auto p-1 [scrollbar-width:none]">
									{tools}
								</div>
							</div>
							{actionRow}
						</div>
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className={cn("space-y-2", className)}>
			<div className="-mt-1 mb-1 -ml-2.5 flex min-w-0 items-center overflow-x-auto p-1 [scrollbar-width:none]">
				{tools}
			</div>
			<div
				// The least height, in lines, as `rows` gave a textarea.
				style={
					{ "--editor-min": `calc(${rows} * 1.5rem + 1rem)` } as CSSProperties
				}
			>
				<RichEditor
					{...editorProps}
					// The same box as a Textarea; a long hint goes on to the next line.
					className="min-h-(--editor-min) w-full rounded-lg border border-transparent bg-input px-2.5 py-2 text-base leading-6 transition-colors placeholder:whitespace-normal focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40"
				/>
			</div>
			{maxLength ? (
				<p className="-mt-1 text-right">{counter("text-[10px]")}</p>
			) : null}
			{livePreview}
		</div>
	);
}
