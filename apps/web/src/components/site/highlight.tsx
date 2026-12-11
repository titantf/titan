import { splitMatches } from "@hype/contracts/search-words";

/** `text` with the searched words marked (plain text when `words` is empty). */
export function Highlight({
	text,
	words,
}: {
	text: string;
	words: readonly string[];
}) {
	if (words.length === 0) {
		return text;
	}
	return splitMatches(text, words).map((part, i) =>
		part.hit ? (
			<mark
				className="rounded-sm bg-primary/15 px-0.5 text-foreground"
				// biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string, never reordered
				key={i}
			>
				{part.text}
			</mark>
		) : (
			part.text
		)
	);
}
