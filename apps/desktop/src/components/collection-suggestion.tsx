// The strip above the Downloads list that offers a collection's other half to
// a player with only its maps or only its models and sounds (#1542). Getting
// it or closing it, either way it is not suggested again.
import { DownloadIcon, XIcon } from "lucide-react";

import { type CollectionView, suggestionFor } from "../lib/collections";
import { useConnection } from "../lib/connection";
import { sizeText } from "../lib/pack-look";
import { useSuggested } from "../lib/suggested";
import { DlButton } from "./download-item";
import { useInstalls } from "./install-provider";

export function CollectionSuggestion({
	collections,
	taken,
	tf2Found,
}: {
	collections: readonly CollectionView[];
	/** Keys of the packs that run or wait. */
	taken: readonly string[];
	tf2Found: boolean;
}) {
	const { enqueue } = useInstalls();
	const online = useConnection().state === "online";
	const [seen, addSeen] = useSuggested();
	const found = online
		? suggestionFor(collections, { queued: taken, seen, tf2Found })
		: null;
	if (!found) {
		return null;
	}
	const { key, keys, name, size, text } = found;
	return (
		<section aria-label={`Suggestion for ${name}`} className="dl-activity">
			<div className="dl-grow">
				<b>{text}</b>
				<p className="dl-meta">
					{name} · {sizeText(size)}
				</p>
			</div>
			<DlButton
				icon={<DownloadIcon />}
				label="Get"
				look="brand"
				name={`${name}: get the other part`}
				onClick={() => {
					addSeen(key);
					enqueue(keys);
				}}
			/>
			<DlButton
				icon={<XIcon />}
				iconOnly
				label="Don't suggest this again"
				look="ghost"
				onClick={() => addSeen(key)}
			/>
		</section>
	);
}
