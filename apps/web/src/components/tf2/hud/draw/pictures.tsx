// The two pictures the board draws: a class emblem (where the game shows a
// class, from the site's class sprites) and the map a screen is drawn over
// (the TF2 main menu art the server covers use). CSS sets the shown size; width and height
// only give the browser the shape before the file arrives.

import type { TfClass } from "@hype/tf-stage";
import Image from "next/image";

export function ClassEmblem({ cls }: { cls: TfClass }) {
	return (
		<svg aria-hidden="true" className="hb-emblem" focusable="false">
			<use href={`/avatars/class/${cls}.svg#s`} />
		</svg>
	);
}

/** The server cover each screen's map set is drawn over. */
const COVERS: Readonly<Record<string, string>> = {
	"2fort": "classic",
	badlands: "koth",
	mannworks: "mvm",
	upward: "payload",
};

function coverOf(set: string): string {
	return `/servers/covers/${COVERS[set] ?? "classic"}.webp`;
}

/** The map a screen is drawn over; the builder's own board loads it first. */
export function MapBackdrop({
	className,
	eager,
	set,
}: {
	className?: string;
	eager: boolean;
	set: string;
}) {
	return (
		<Image
			alt=""
			className={className}
			height={720}
			loading={eager ? "eager" : "lazy"}
			src={coverOf(set)}
			unoptimized
			width={1280}
		/>
	);
}
