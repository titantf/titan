"use client";

import { cn } from "@hype/ui/lib/utils";
import { isOrderedList } from "@platejs/list";
import type { TElement, TImageElement, TLinkElement } from "platejs";
import type { PlateElementProps, RenderNodeWrapper } from "platejs/react";
import { PlateElement, useSelected } from "platejs/react";
import type { ReactNode } from "react";

/** A link: drawn by the typography, not followed while editing. */
export function LinkElement(props: PlateElementProps<TLinkElement>) {
	return (
		<PlateElement
			{...props}
			as="a"
			attributes={{
				...props.attributes,
				href: props.element.url,
				// Editing text: a click places the caret instead of leaving.
				onClick: (event) => event.preventDefault(),
				title: props.element.url,
			}}
			className="cursor-text underline"
		>
			{props.children}
		</PlateElement>
	);
}

/** An image from `![alt](url)`. */
export function ImageElement(props: PlateElementProps<TImageElement>) {
	const selected = useSelected();
	const caption = props.element.caption as { text?: string }[] | undefined;
	const alt = caption?.map((node) => node.text ?? "").join("");
	return (
		<PlateElement {...props} className="my-2">
			<div contentEditable={false}>
				{/* biome-ignore lint/performance/noImgElement: any image link a player writes */}
				{/* biome-ignore lint/correctness/useImageSize: the size of a player's image is not known */}
				<img
					alt={alt ?? ""}
					className={cn(
						"max-h-80 max-w-full rounded-xl",
						selected && "ring-ring ring-offset-background ring-2 ring-offset-2"
					)}
					src={props.element.url}
				/>
			</div>
			{props.children}
		</PlateElement>
	);
}

/** A `---` rule. `<hr>` takes no children, so it sits beside them. */
export function RuleElement(props: PlateElementProps) {
	const selected = useSelected();
	return (
		<PlateElement {...props} className="py-2">
			<div contentEditable={false}>
				<hr
					className={cn(
						"bg-muted-foreground/30 my-0! h-0.5 rounded-full border-0",
						selected && "bg-ring"
					)}
				/>
			</div>
			{props.children}
		</PlateElement>
	);
}

/** One list item in its own `<ul>`/`<ol>`, so it shows its bullet or number. */
function ListItem({
	element,
	children,
}: {
	element: TElement;
	children: ReactNode;
}) {
	const ordered = isOrderedList(element);
	const List = ordered ? "ol" : "ul";
	// The indent plugin gives the item its left margin; the marker sits in it.
	return (
		<List
			className="m-0! p-0!"
			start={ordered ? (element.listStart as number | undefined) : undefined}
			style={{ listStyleType: ordered ? "decimal" : "disc" }}
		>
			<li className="my-0! pl-1">{children}</li>
		</List>
	);
}

/** Lists are indented blocks in Plate; this wraps each list item. */
export const ListWrapper: RenderNodeWrapper = (props) => {
	if (!props.element.listStyleType) {
		return;
	}
	return (wrapped) => (
		<ListItem element={props.element}>{wrapped.children}</ListItem>
	);
};
