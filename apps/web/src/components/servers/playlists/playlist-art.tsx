import { Settled } from "@/components/site/settled";
import { mapSources } from "@/lib/art-src";
import "@/servers-list.css";

/** A playlist's key art, filling the tile or the bar around it. */
export function Art({ src }: { src: string }) {
	return (
		<Settled>
			{/* biome-ignore lint/performance/noImgElement: staff map thumbnails are outside https pictures of any size; a plain img keeps them off the image optimizer */}
			<img
				alt=""
				className="playlist-art"
				decoding="async"
				height={360}
				loading="lazy"
				{...mapSources(src, 640)}
				width={640}
			/>
		</Settled>
	);
}
