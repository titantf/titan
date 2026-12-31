import {
	Children,
	type ComponentProps,
	cloneElement,
	isValidElement,
	type ReactElement,
	type ReactNode,
} from "react";
import "@/docs.css";

type Parent = ReactElement<{ children?: ReactNode }>;

const isParent = (node: ReactNode): node is Parent => isValidElement(node);

/** The elements with this tag in `node`, in order, at any depth. */
const tagged = (node: ReactNode, tag: string): Parent[] =>
	Children.toArray(node)
		.filter(isParent)
		.flatMap((child) =>
			child.type === tag ? [child] : tagged(child.props.children, tag)
		);

const textOf = (node: ReactNode): string =>
	Children.toArray(node)
		.map((child) =>
			isParent(child) ? textOf(child.props.children) : String(child)
		)
		.join("");

/** What the docs write in a cell with nothing to say. */
const NOTHING = new Set(["", "—"]);

/** The same rows, each cell with the name of its column for `docs.css`. */
function labelled(node: ReactNode, names: readonly string[]): ReactNode {
	let column = 0;
	return Children.map(node, (child) => {
		if (!isParent(child)) {
			return child;
		}
		if (child.type === "td") {
			const name = names[column];
			column += 1;
			const nothing = NOTHING.has(textOf(child.props.children).trim());
			return cloneElement(child, {
				"data-label": name || undefined,
				"data-none": nothing ? "" : undefined,
			} as object);
		}
		return cloneElement(
			child,
			undefined,
			labelled(child.props.children, names)
		);
	});
}

/** Two columns fit a phone as they are. */
const STACKS_FROM = 3;

/** From five columns on, the article has no room for a cell with a sentence. */
const WIDE_FROM = 5;
const SENTENCE = 60;

/**
 * A table of the docs. With three or more columns a phone has no room for it:
 * there each row is a block, its first cell on top and every other cell under
 * it with the name of its column, without the empty ones (`docs.css`). A table
 * with five or more columns and a sentence in one is drawn like that on every
 * screen. Wider screens show the other tables as they are, and one that is still
 * too wide scrolls sideways inside its panel; the page never does.
 */
export function DocsTable({ children, ...props }: ComponentProps<"table">) {
	const names = tagged(children, "th").map((th) =>
		textOf(th.props.children).trim()
	);
	const stacks = names.length >= STACKS_FROM;
	const always =
		names.length >= WIDE_FROM &&
		tagged(children, "td").some(
			(td) => textOf(td.props.children).length > SENTENCE
		);
	const mode = always ? "always" : "";
	const rows = stacks ? labelled(children, names) : children;
	return (
		<div
			className="docs-table scroll-fade-x"
			data-stack={stacks ? mode : undefined}
		>
			<table {...props}>{rows}</table>
		</div>
	);
}
