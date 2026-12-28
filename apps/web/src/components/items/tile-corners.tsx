import { BookCheckIcon } from "lucide-react";

/** Top left corner: "New" until it was opened, "Ltd". */
export function CornerWords({
	limited,
	unseen,
}: {
	limited: boolean;
	unseen: boolean;
}) {
	if (!(limited || unseen)) {
		return null;
	}
	return (
		<span className="absolute top-0.5 left-0.5 flex items-center gap-0.5">
			{unseen ? (
				<span className="inline-flex h-4 items-center rounded-full bg-brand px-1.5 font-bold text-[10px] text-brand-foreground leading-none">
					New
				</span>
			) : null}
			{limited ? (
				<span className="rounded bg-foreground px-1 font-mono text-[9px] text-background uppercase">
					Ltd
				</span>
			) : null}
		</span>
	);
}

/** Top right: the item is in your collection book. */
export function InBookMark() {
	return (
		<span
			className="absolute top-0.5 right-0.5 rounded bg-background/90 p-0.5 text-success"
			title="In your book"
		>
			<BookCheckIcon aria-hidden className="size-3" />
		</span>
	);
}
