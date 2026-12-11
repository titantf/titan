import { PageContainer } from "@/components/site/page-header";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";

const CARDS = Array.from({ length: 8 }, (_, n) => `card-${n}`);

/**
 * The market page's frame while it loads (tape, header, grid), drawn by
 * Skullet: every block is an empty box at the real size, so nothing shows
 * but the skeleton.
 */
export default function MarketLoading() {
	return (
		<PageContainer>
			<LoadingPart label="Opening the Marketplace" loading>
				<div className="mb-4 h-10 rounded-full" {...SKULLET_BLOCK} />
				<div className="h-72 rounded-3xl sm:h-64" {...SKULLET_BLOCK} />
				<div className="grid grid-cols-2 gap-2 pt-6 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
					{CARDS.map((key) => (
						<div
							className="aspect-[3/4] rounded-2xl"
							key={key}
							{...SKULLET_BLOCK}
						/>
					))}
				</div>
			</LoadingPart>
		</PageContainer>
	);
}
