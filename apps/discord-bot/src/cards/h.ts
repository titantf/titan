// A tiny element builder for satori: the same { type, props } objects JSX
// would make, without React. Every div is a flex box (satori needs display
// set on any element with more than one child).

export type Style = Record<string, string | number>;

export type Child = CardNode | string | null | false | undefined;

export interface CardNode {
	key: null;
	props: {
		children?: Child[];
		height?: number;
		src?: string;
		style?: Style;
		width?: number;
	};
	type: "div" | "img";
}

export function h(style: Style, ...children: Child[]): CardNode {
	return {
		key: null,
		props: {
			children: children.filter(
				(c) => c !== null && c !== false && c !== undefined
			),
			style: { display: "flex", ...style },
		},
		type: "div",
	};
}

export function img(
	src: string,
	width: number,
	height: number,
	style: Style = {}
): CardNode {
	return {
		key: null,
		props: { height, src, style: { height, width, ...style }, width },
		type: "img",
	};
}
