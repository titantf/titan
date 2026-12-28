import { PET_BOARDS, type PetBoardId } from "@hype/contracts/pets/boards";

import { ScopeChip } from "@/components/stats/board-scope-bar";

export const PET_BOARDS_PATH = "/pets/leaderboards";

const LABELS: Record<PetBoardId, string> = {
	level: "Highest level",
	rarest: "Rarest",
	species: "Most species",
};

/** `?board=` of the page: the highest level unless it asks for another. */
export const petBoardOf = (value: string): PetBoardId =>
	PET_BOARDS.find((board) => board === value) ?? "level";

/** The link of a board (the highest level is the plain page). */
export const petBoardHref = (board: PetBoardId): string =>
	board === "level" ? PET_BOARDS_PATH : `${PET_BOARDS_PATH}?board=${board}`;

/** The three pet boards as links, so each can be shared. */
export function PetBoardSwitch({ board }: { board: PetBoardId }) {
	return (
		<nav aria-label="Pet board" className="mb-4 flex flex-wrap gap-2">
			{PET_BOARDS.map((id) => (
				<ScopeChip active={id === board} href={petBoardHref(id)} key={id}>
					{LABELS[id]}
				</ScopeChip>
			))}
		</nav>
	);
}
