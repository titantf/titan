import { cn } from "@hype/ui/lib/utils";

/** TF2's own team and class colours, as hues for the light behind a card. */
const HUES = [18, 32, 48, 96, 150, 188, 214, 262, 330] as const;
const LETTER = /[\p{L}\p{N}]/u;
const SPACES = /\s+/;
/** A prime under 2^32: keeps the hash a whole number, with no bit tricks. */
const HASH_MOD = 4_294_967_291;

/** A small stable number from text: the same title always gets the same look. */
export function seedOf(text: string): number {
	let hash = 7;
	for (const ch of text) {
		hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) % HASH_MOD;
	}
	return hash;
}

/** "Name Tag: " before a name: every card of a kind would get its letters. */
const KIND_PREFIX = /^[^:]{2,30}:\s+(?=.*[\p{L}\p{N}])/u;

/** Up to two capitals of a title: "Fire Ball" is "FB", "Fire" is "FI". */
export function initialsOf(title: string): string {
	const words = title
		.replace(KIND_PREFIX, "")
		.split(SPACES)
		.map((word) => Array.from(word).filter((ch) => LETTER.test(ch)))
		.filter((chars) => chars.length > 0);
	const first = words[0] ?? [];
	const letters =
		words.length > 1
			? `${first[0]}${words[1]?.[0]}`
			: first.slice(0, 2).join("");
	return letters.toLocaleUpperCase() || "T";
}

/**
 * The picture of a workshop card that has none: a dark square lit by two
 * colours taken from the title (so neighbours differ, and a card keeps its
 * look), the title's initials in the display face and what kind of thing it
 * is. Plain CSS, no image to fetch, no border.
 */
export function DefaultThumbnail({
	className,
	label,
	title,
}: {
	className?: string;
	/** What it is, e.g. "Item, Name Tag". */
	label: string;
	title: string;
}) {
	const seed = seedOf(title);
	const warm = HUES[seed % HUES.length] ?? 214;
	const second = HUES[Math.floor(seed / 256) % HUES.length] ?? 188;
	return (
		<div
			aria-hidden
			className={cn(
				"absolute inset-0 flex flex-col items-center justify-center gap-1 overflow-hidden text-white",
				className
			)}
			style={{
				backgroundColor: "oklch(0.2 0.02 250)",
				backgroundImage: [
					`radial-gradient(120% 90% at 18% 12%, oklch(0.62 0.17 ${warm} / 0.7), transparent 62%)`,
					`radial-gradient(110% 80% at 92% 100%, oklch(0.7 0.14 ${second} / 0.55), transparent 60%)`,
					"radial-gradient(90% 70% at 100% 100%, oklch(0.82 0.13 215 / 0.35), transparent 70%)",
				].join(", "),
			}}
		>
			<span className="font-bold font-display text-3xl leading-none tracking-wide [text-shadow:0_2px_10px_rgb(0_0_0/0.45)] sm:text-4xl">
				{initialsOf(title)}
			</span>
			<span className="line-clamp-2 max-w-[90%] text-center font-medium text-[0.6875rem] text-white/80 uppercase leading-snug tracking-wider">
				{label}
			</span>
		</div>
	);
}
