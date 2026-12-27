import {
	CHEATER_LISTS,
	type CheaterListId,
} from "@hype/contracts/cheater-lists";

/** A public cheater list by name, with its page on GitHub. */
export function ListLink({ id }: { id: CheaterListId }) {
	const list = CHEATER_LISTS.find((l) => l.id === id);
	return list ? (
		<a
			className="font-medium underline-offset-4 hover:underline"
			href={list.pageUrl}
			rel="noopener noreferrer"
			target="_blank"
		>
			{list.name}
		</a>
	) : null;
}

/** The last year anyone added to a list. */
export const listYear = (id: CheaterListId) =>
	CHEATER_LISTS.find((l) => l.id === id)?.updatedYear;
