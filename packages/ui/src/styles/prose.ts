// The typography plugin (`prose`) with two of its rules written another way.
//
// 1. It takes the top margin off whatever follows a heading or a line with
// `h2 + *`. A selector that starts at any element and ends at any element makes
// the browser work out the styles of the whole page for every single element
// that is put in it, also on a page without any `prose` (#1459): 160 ms instead
// of 2 ms on a long table, on a fast computer. With the elements named, it looks
// at those alone. sibling-rules.test.ts keeps such rules out of our own CSS.
//
// 2. It leaves out what stands in a `not-prose` box with
// `:not([class~="not-prose"] *)`. That asks for a part of the attribute, so any
// class that changes on any box made the browser work out the styles of
// everything inside it again (#2814): 115 to 145 ms on a chat with 100 lines.
// `.not-prose` says the same and only counts when that class changes.
// class-part-rules.test.ts keeps such rules out of our own CSS.
import typography from "@tailwindcss/typography";

type Rules = Record<string, unknown>;
interface Typography {
	config: {
		theme: { typography: Record<string, { css: Rules | Rules[] }> };
	};
	handler: (api: PluginApi) => void;
}
interface PluginApi {
	addComponents: (groups: Rules[]) => void;
	addVariant: (name: string, selector: string) => void;
}

// Its own types leave out the config and say that the handler is given nothing.
const { config, handler } = typography() as unknown as Typography;

/** What `prose` gives a top margin, so what may have one to take off. */
const SPACED =
	":is(p, ul, ol, dl, blockquote, pre, table, figure, picture, img, video, hr, h2, h3, h4)";
const NEXT_TO_ANY = " + *";

const named = (rules: Rules): Rules =>
	Object.fromEntries(
		Object.entries(rules).map(([selector, rule]) => [
			selector.endsWith(NEXT_TO_ANY)
				? selector.replace(NEXT_TO_ANY, ` + ${SPACED}`)
				: selector,
			rule,
		])
	);

const sizes = Object.fromEntries(
	Object.entries(config.theme.typography).map(([size, { css }]) => [
		size,
		{ css: Array.isArray(css) ? css.map(named) : named(css) },
	])
);

const byClass = (selector: string): string =>
	selector.replaceAll('[class~="not-prose"]', ".not-prose");

const allByClass = (rules: Rules): Rules =>
	Object.fromEntries(
		Object.entries(rules).map(([selector, rule]) => [
			byClass(selector),
			rule && typeof rule === "object" && !Array.isArray(rule)
				? allByClass(rule as Rules)
				: rule,
		])
	);

export default {
	config: { theme: { typography: sizes } },
	handler: (api: PluginApi) =>
		handler({
			...api,
			addComponents: (groups) => api.addComponents(groups.map(allByClass)),
			addVariant: (name, selector) => api.addVariant(name, byClass(selector)),
		}),
};
