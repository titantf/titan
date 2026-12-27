/**
 * What a question typed in the site search is about (#2320): "how do i get
 * gems" asks for gems. Pure, shared by the pages and the docs search.
 */
import { foldText } from "@hype/contracts/search-rank";

const wordSet = (words: string) => new Set(words.split(" "));

/** A first word that makes it a question. */
const ASKS = wordSet(
	"how what whats where wheres when why who which can could do does did is are am will should i im"
);
/** A word that makes it a complaint: "launcher not working". */
const FAILS = wordSet("not doesnt isnt wont cant dont broken stopped");
/** The words of a question that every page has. */
const SMALL = wordSet(
	"a an the i im ive me my we you your it its this that there to of for in on at by with from and or so if how what whats where wheres when why who which can could cant do does did dont doesnt is are was were isnt am be been get got have has will wont would should need want find use not no work works working broken stopped up please"
);
const APOSTROPHE = /['\u2019]/g;

/** The words that say what it is about; not a question: as it was typed. */
export function askedFor(typed: string): string {
	const words = foldText(typed.replace(APOSTROPHE, "")).split(" ");
	const question =
		ASKS.has(words[0] ?? "") || words.slice(1).some((word) => FAILS.has(word));
	const about = question ? words.filter((word) => !SMALL.has(word)) : [];
	return about.length > 0 ? about.join(" ") : typed.trim();
}
