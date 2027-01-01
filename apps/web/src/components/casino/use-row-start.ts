import { useState } from "react";

/**
 * Where "In a row" starts: the number the player typed, else the first free
 * one. The first free number moves on as soon as tickets are bought, also by
 * an order whose answer got lost. So an order keeps its start (`keep`) until
 * it is known to be done (`forget`): pressing again then repeats that order
 * instead of buying the next numbers too.
 */
export function useRowStart(firstFree: number) {
	const [text, setText] = useState("");
	const value = Number(text || firstFree);
	return {
		forget: () => setText(""),
		keep: () => setText(String(value)),
		setText,
		text,
		value,
	};
}
