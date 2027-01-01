"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	BlockquoteRules,
	BoldRules,
	CodeRules,
	HeadingRules,
	HorizontalRuleRules,
	ItalicRules,
	StrikethroughRules,
} from "@platejs/basic-nodes";
import {
	BlockquotePlugin,
	BoldPlugin,
	CodePlugin,
	H1Plugin,
	H2Plugin,
	H3Plugin,
	H4Plugin,
	H5Plugin,
	H6Plugin,
	HorizontalRulePlugin,
	ItalicPlugin,
	StrikethroughPlugin,
} from "@platejs/basic-nodes/react";
import { CodeBlockRules, toggleCodeBlock } from "@platejs/code-block";
import { CodeBlockPlugin } from "@platejs/code-block/react";
import { IndentPlugin } from "@platejs/indent/react";
import { LinkRules, upsertLink } from "@platejs/link";
import { LinkPlugin } from "@platejs/link/react";
import { BulletedListRules, OrderedListRules, toggleList } from "@platejs/list";
import { ListPlugin } from "@platejs/list/react";
import { MarkdownPlugin } from "@platejs/markdown";
import { KEYS, TrailingBlockPlugin, type Value } from "platejs";
import {
	createPlatePlugin,
	Plate,
	PlateContent,
	type PlateEditor,
	usePlateEditor,
} from "platejs/react";
import {
	type CSSProperties,
	type KeyboardEvent,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { proseClassName } from "@/components/site/prose-class";

import {
	ImageElement,
	LinkElement,
	ListWrapper,
	RuleElement,
} from "./elements";
import { itemNode } from "./item-node";
import {
	LIST_TARGETS,
	markdownOptions,
	markdownToValue,
	valueToMarkdown,
} from "./markdown";
import { ItemPlugin, MentionPlugin, PagePlugin } from "./mention-element";
import { startMention, useEditorMentions } from "./mentions";
import { pageNode } from "./page-node";
import {
	asWritten,
	emptyEchoes,
	isBlank,
	received,
	sent,
	type Untouched,
} from "./sync";
import { TabPlugin } from "./tab";
import type { RichEditorHandle, RichEditorProps } from "./types";
import { usePicturePaste } from "./use-picture-paste";
import { wrapSelection } from "./wrap-selection";

const ImagePlugin = createPlatePlugin({
	key: KEYS.img,
	node: { component: ImageElement, isElement: true, isVoid: true },
});

/**
 * What the editor knows. Typing Markdown works as a shortcut too: `**bold**`,
 * `_italic_`, `# ` for a heading, `- ` or `1. ` for a list, `> ` for a quote,
 * `---` for a rule and three backticks for code.
 */
const plugins = [
	BoldPlugin.configure({ inputRules: [BoldRules.markdown({ variant: "*" })] }),
	ItalicPlugin.configure({
		inputRules: [
			ItalicRules.markdown({ variant: "_" }),
			ItalicRules.markdown({ variant: "*" }),
		],
	}),
	StrikethroughPlugin.configure({
		inputRules: [StrikethroughRules.markdown()],
	}),
	CodePlugin.configure({ inputRules: [CodeRules.markdown()] }),
	...[H1Plugin, H2Plugin, H3Plugin, H4Plugin, H5Plugin, H6Plugin].map(
		(plugin) => plugin.configure({ inputRules: [HeadingRules.markdown()] })
	),
	BlockquotePlugin.configure({ inputRules: [BlockquoteRules.markdown()] }),
	HorizontalRulePlugin.configure({
		inputRules: [HorizontalRuleRules.markdown()],
	}).withComponent(RuleElement),
	CodeBlockPlugin.configure({
		inputRules: [CodeBlockRules.markdown({ on: "match" })],
	}),
	LinkPlugin.configure({
		inputRules: [
			LinkRules.markdown(),
			LinkRules.autolink({ variant: "paste" }),
			LinkRules.autolink({ variant: "space" }),
		],
	}).withComponent(LinkElement),
	ImagePlugin,
	MentionPlugin,
	ItemPlugin,
	PagePlugin,
	IndentPlugin.configure({ inject: { targetPlugins: LIST_TARGETS } }),
	ListPlugin.configure({
		inject: { targetPlugins: LIST_TARGETS },
		inputRules: [BulletedListRules.markdown(), OrderedListRules.markdown()],
		render: { belowNodes: ListWrapper },
	}),
	MarkdownPlugin.configure({ options: markdownOptions }),
	// Always a plain line at the end, so there is a way out below a code
	// block, a quote or an image.
	TrailingBlockPlugin,
	TabPlugin,
];

/**
 * The look of a posted post. Paragraphs are drawn as <div>, which the post
 * typography does not space: give them the gap a posted paragraph has, and
 * list items the small one.
 */
export const POST_TYPOGRAPHY = cn(
	proseClassName("sm"),
	"[&_.slate-p:has(>ul,>ol)]:my-[0.286em] [&_.slate-p]:my-[1.143em]"
);

/**
 * The prompt of an empty box. The editor library draws its own as an element
 * in the text and takes it out when a phone keyboard starts a word, which
 * swaps the nodes under that word and makes the keyboard type it twice
 * (#911). This one is only a style on the first line (`data-prompt`), so the
 * text under the keyboard never changes. It takes the padding of that line,
 * so in an empty code block it starts where the text will.
 */
const PROMPT_CLASS = cn(
	"data-prompt:[&>:first-child]:relative",
	"data-prompt:[&>:first-child]:before:pointer-events-none data-prompt:[&>:first-child]:before:absolute data-prompt:[&>:first-child]:before:inset-x-0 data-prompt:[&>:first-child]:before:p-[inherit] data-prompt:[&>:first-child]:before:top-0 data-prompt:[&>:first-child]:before:select-none",
	"data-prompt:[&>:first-child]:before:text-muted-foreground data-prompt:[&>:first-child]:before:content-(--rich-prompt)"
);

const HEADINGS = [KEYS.h1, KEYS.h2, KEYS.h3, KEYS.h4, KEYS.h5, KEYS.h6];
const MARKS = {
	bold: KEYS.bold,
	code: KEYS.code,
	italic: KEYS.italic,
	strikethrough: KEYS.strikethrough,
} as const;

const paragraph = () => ({ children: [{ text: "" }], type: KEYS.p });

/** What a toolbar outside the editor can ask of it. */
function createHandle(editor: PlateEditor): RichEditorHandle {
	const selectedText = () =>
		editor.selection ? editor.api.string(editor.selection) : "";
	// A menu or popover that just closed hands the focus back to its own
	// button a moment later; the caret belongs in the text, so take it back.
	// Until the next press: that can open another one, which must stay (#6344).
	const focus = () => {
		editor.tf.focus();
		const until = performance.now() + 400;
		const done = new AbortController();
		document.addEventListener("pointerdown", () => done.abort(), {
			capture: true,
			signal: done.signal,
		});
		const check = () => {
			if (done.signal.aborted) {
				return;
			}
			const active = document.activeElement;
			if (active instanceof HTMLButtonElement || active === document.body) {
				editor.tf.focus();
			}
			if (performance.now() < until) {
				requestAnimationFrame(check);
			} else {
				done.abort();
			}
		};
		requestAnimationFrame(check);
	};
	return {
		focus,
		insertImage: (url, alt = "") => {
			focus();
			editor.tf.insertNodes(
				[
					{
						caption: alt ? [{ text: alt }] : undefined,
						children: [{ text: "" }],
						type: KEYS.img,
						url,
					},
					paragraph(),
				],
				// On an empty line the image takes the line, it does not leave it
				// behind as a gap.
				{ removeEmpty: true, select: true }
			);
		},
		insertItem: (name, target) => {
			focus();
			editor.tf.insertNodes([itemNode(name, target), { text: " " }], {
				select: true,
			});
		},
		insertLink: (url) => {
			focus();
			// The address itself is the text when nothing is selected.
			upsertLink(editor, { text: selectedText() ? undefined : url, url });
		},
		insertPage: (target) => {
			focus();
			editor.tf.insertNodes([pageNode(target), { text: " " }], {
				select: true,
			});
		},
		insertRule: () => {
			focus();
			editor.tf.insertNodes(
				[{ children: [{ text: "" }], type: KEYS.hr }, paragraph()],
				{ removeEmpty: true, select: true }
			);
		},
		insertText: (text) => {
			focus();
			editor.tf.insertText(text);
		},
		startMention: () => {
			focus();
			startMention(editor);
		},
		toggleCodeBlock: () => {
			focus();
			toggleCodeBlock(editor);
		},
		toggleHeading: (level) => {
			focus();
			editor.tf.toggleBlock(HEADINGS[level - 1] ?? KEYS.h1);
		},
		toggleList: (style) => {
			focus();
			toggleList(editor, { listStyleType: style });
		},
		toggleMark: (mark) => {
			focus();
			editor.tf.toggleMark(MARKS[mark]);
		},
		toggleQuote: () => {
			focus();
			editor.tf.toggleBlock(KEYS.blockquote, { wrap: true });
		},
		wrapText: (before, after, fallback) => {
			focus();
			wrapSelection(editor, before, after, fallback);
		},
	};
}

/** `text` as the editor reads it right after it was put in. */
const putIn = (editor: PlateEditor, text: string): Untouched => ({
	reads: valueToMarkdown(editor.children),
	text: text.trim() ? text : "",
});

/**
 * The text box of the post and forum composers: what you type shows as it
 * will look (bold is bold, a list is a list), and it reads and writes the
 * same Markdown the server stores, so nothing else changes.
 */
export function RichEditor({
	value,
	onChange,
	placeholder,
	autoFocus,
	id,
	"aria-label": ariaLabel,
	"aria-describedby": describedBy,
	"aria-invalid": invalid,
	className,
	typography = POST_TYPOGRAPHY,
	onPictures,
	onReady,
	pages = false,
}: RichEditorProps) {
	const editor = usePlateEditor({
		autoSelect: autoFocus ? "end" : undefined,
		plugins,
		value: () => markdownToValue(value),
	});
	// The Markdown this editor last handed out, and what it handed out that
	// the page has not passed back yet: only a `value` it never wrote came
	// from outside (the form was cleared after posting, a reply was started).
	// A late echo must not reset the box under a phone keyboard (sync.ts).
	const emitted = useRef(value);
	const untouched = useRef<Untouched | null>(null);
	untouched.current ??= putIn(editor, value);
	const echoes = useRef(emptyEchoes());
	const seen = useRef(value);
	const latest = useRef(onChange);
	latest.current = onChange;
	// A phone keyboard is building a word: the text under it stays as it is.
	const [composing, setComposing] = useState(false);
	const [blank, setBlank] = useState(() => isBlank(editor.children));

	useEffect(() => {
		// While a word is being built, a new `value` waits for its end.
		if (composing || value === seen.current) {
			return;
		}
		seen.current = value;
		const echo = received(echoes.current, value);
		echoes.current = echo.queue;
		if (echo.outside && value !== emitted.current) {
			emitted.current = value;
			editor.tf.setValue(markdownToValue(value));
			untouched.current = putIn(editor, value);
			// Carry on typing after what was put in.
			editor.tf.select(editor.api.end([]));
		}
	}, [editor, value, composing]);

	const picturePaste = usePicturePaste(editor, onPictures);
	const mentions = useEditorMentions(editor, pages);
	const handle = useMemo(() => createHandle(editor), [editor]);
	// Before paint, so the composer swaps its placeholder for the editor in
	// one frame.
	useLayoutEffect(() => {
		onReady?.(handle);
	}, [handle, onReady]);

	// A Label (htmlFor = id) cannot name a contenteditable box: read its text.
	const [labelText, setLabelText] = useState<string | undefined>();
	useEffect(() => {
		if (!(id && !ariaLabel)) {
			return;
		}
		const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
		setLabelText(label?.textContent?.trim() || undefined);
	}, [id, ariaLabel]);

	const handleChange = ({ value: next }: { value: Value }) => {
		mentions.onValueChange();
		setBlank(isBlank(next));
		const read = valueToMarkdown(next);
		const markdown = untouched.current
			? asWritten(untouched.current, read)
			: read;
		if (markdown !== emitted.current) {
			emitted.current = markdown;
			echoes.current = sent(echoes.current, markdown);
			latest.current(markdown);
		}
	};
	const prompt = Boolean(placeholder) && blank && !composing;

	// Shift+Enter is a new line in the same paragraph, as in every chat box.
	// Ctrl+Enter leaves a code block or a quote for a plain line below it.
	const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "Enter" || event.nativeEvent.isComposing) {
			return;
		}
		if (event.shiftKey) {
			event.preventDefault();
			editor.tf.insertText("\n");
		} else if (event.ctrlKey || event.metaKey) {
			event.preventDefault();
			editor.tf.insertExitBreak();
		}
	};

	return (
		<Plate
			editor={editor}
			onSelectionChange={mentions.onSelectionChange}
			onValueChange={handleChange}
		>
			<PlateContent
				{...mentions.boxProps}
				aria-describedby={describedBy}
				aria-invalid={invalid}
				aria-label={ariaLabel ?? labelText ?? placeholder ?? "Message"}
				aria-multiline
				aria-placeholder={prompt ? placeholder : undefined}
				autoFocus={autoFocus}
				className={cn(
					typography,
					// Single newlines are line breaks on this site.
					"whitespace-pre-wrap outline-none",
					PROMPT_CLASS,
					"[&>:first-child]:mt-0! [&>:last-child]:mb-0!",
					className
				)}
				data-prompt={prompt ? "" : undefined}
				data-slot="rich-editor"
				disableDefaultStyles
				id={id}
				onBlur={() => {
					setComposing(false);
					mentions.onBlur();
				}}
				onCompositionEnd={() => {
					setComposing(false);
					mentions.onCompositionEnd();
				}}
				onCompositionStart={() => {
					setComposing(true);
					mentions.onCompositionStart();
				}}
				onKeyDown={handleKeyDown}
				// The @ picker's keys come before the editor's own.
				onKeyDownCapture={mentions.onKeyDownCapture}
				role="textbox"
				style={
					placeholder
						? ({
								"--rich-prompt": JSON.stringify(placeholder),
							} as CSSProperties)
						: undefined
				}
				{...picturePaste}
			/>
			{mentions.list}
		</Plate>
	);
}
