import { Skeleton } from "@hype/ui/components/skeleton";

/**
 * The Medals card's place until its medals are read. The card is about 1900 px
 * on a phone and the last large one of the page: with no place for it, it
 * pushed the page's foot off the screen of a reader who was quicker (a layout
 * shift of 0.88, #5182). So there it is a whole screen high.
 */
export function MedalsPlace() {
	return (
		<div aria-busy="true" className="flex min-h-64 flex-col max-lg:min-h-svh">
			<span className="sr-only">Loading the medals</span>
			<Skeleton className="flex-1 rounded-xl" />
		</div>
	);
}
