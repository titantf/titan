import { Fragment, type ReactNode } from "react";

/**
 * A mission's name for a heading: "Ctrl+Alt+Destruction" may go to the next
 * line after a "+", so a phone never cuts it inside a word. A name without
 * one stays plain text.
 */
export function missionTitle(name: string): ReactNode {
	const parts = name.split("+");
	if (parts.length === 1) {
		return name;
	}
	return parts.map((part, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one name never move
		<Fragment key={at}>
			{at > 0 ? (
				<>
					+<wbr />
				</>
			) : null}
			{part}
		</Fragment>
	));
}
