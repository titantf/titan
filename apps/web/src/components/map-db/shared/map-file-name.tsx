import { Fragment } from "react";

/**
 * A map's file name in full: on a narrow card it goes to the next line after
 * a "_", and inside a part only when that part alone is too long.
 */
export function MapFileName({ name }: { name: string }) {
	const parts = name.split("_");
	return (
		<span className="break-words">
			{parts.map((part, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one name never move
				<Fragment key={at}>
					{at > 0 ? (
						<>
							_<wbr />
						</>
					) : null}
					{part}
				</Fragment>
			))}
		</span>
	);
}
