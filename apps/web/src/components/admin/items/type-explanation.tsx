// THE place for the shared explanation of an item type.
//
// The owner asked for one explanation per item type, written once, not
// repeated in every item's description. The item model branch
// (eng/item-schema) adds them as ITEM_TYPE_EXPLANATIONS in
// packages/contracts/src/item-schema.ts and strips them from descriptions.
//
// SWAP POINT: when that branch lands, make `typeExplanationOf` return
// `ITEM_TYPE_EXPLANATIONS[type] ?? null`. The editor shows the text
// read-only under the Type field and never writes it into the description;
// until then it only tells staff where the explanation will come from.

/** The shared explanation of an item type, or null while there is none. */
export function typeExplanationOf(_type: string): string | null {
	return null;
}

/** Read-only: what players are told about every item of this type. */
export function TypeExplanation({ type }: { type: string }) {
	const explanation = typeExplanationOf(type);
	return (
		<div className="bg-tint rounded-lg p-3 text-sm sm:col-span-2">
			<p className="font-medium">What players are told about {type} items</p>
			{explanation ? (
				<p className="text-muted-foreground mt-1 whitespace-pre-line">
					{explanation}
				</p>
			) : (
				<p className="text-muted-foreground mt-1">
					Each item type gets one shared explanation, shown with every item of
					the type. It is not set up yet. Do not explain the type in the
					description below: describe only this item.
				</p>
			)}
		</div>
	);
}
