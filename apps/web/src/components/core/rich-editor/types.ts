/** What a toolbar outside the editor can ask of it (`onReady` hands it over). */
export interface RichEditorHandle {
	focus: () => void;
	insertImage: (url: string, alt?: string) => void;
	/** A link on the selection, or the address itself when nothing is selected. */
	insertLink: (url: string) => void;
	insertRule: () => void;
	/** Plain text at the caret: emotes, mentions, embeds. */
	insertText: (text: string) => void;
	toggleCodeBlock: () => void;
	toggleHeading: (level: 1 | 2 | 3 | 4 | 5 | 6) => void;
	toggleList: (style: "disc" | "decimal") => void;
	toggleMark: (mark: "bold" | "italic" | "strikethrough" | "code") => void;
	toggleQuote: () => void;
	/**
	 * The forum's own tags around the selection (`[spoiler]…[/spoiler]`), or
	 * around `fallback` when nothing is selected. They stay text: the preview
	 * under the editor shows what they turn into.
	 */
	wrapText: (before: string, after: string, fallback: string) => void;
}

export interface RichEditorProps {
	"aria-describedby"?: string;
	"aria-invalid"?: boolean;
	"aria-label"?: string;
	autoFocus?: boolean;
	className?: string;
	id?: string;
	onChange: (markdown: string) => void;
	/** The editor's commands, for a toolbar outside it. */
	onReady?: (handle: RichEditorHandle) => void;
	placeholder?: string;
	/**
	 * Classes that draw the text as it will look once posted. Posts are the
	 * default; the forum passes its own.
	 */
	typography?: string;
	/** The draft as the site's Markdown. */
	value: string;
}
