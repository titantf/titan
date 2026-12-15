// Help center content pack: the topics and articles `syncHelpCenter` (../sync)
// writes into the help center. Article texts live in the topic files next to
// this one. To change an article, edit its text: the next sync run writes it
// wherever nobody edited the stored copy. Set `revised` to the current time
// (ISO) as well to replace staff edits made before it.

export interface HelpPackCategory {
	description: string;
	/** Stable key, stored as the topic's `slug`. */
	key: string;
	/** Earlier names of the topic (the legacy import writes these back). */
	legacyNames: readonly string[];
	name: string;
	priority: number;
}

export interface HelpPackArticle {
	category: string;
	content: string;
	featured: boolean;
	/** True for a rewrite of a legacy article: `number` is its legacy number. */
	legacy: boolean;
	/** Article number (URL /help/article/<number>). New articles use 101 and up. */
	number: number;
	/** ISO time of this text; the sync writes it while the stored copy is older. */
	revised: string;
	slug: string;
	title: string;
}
