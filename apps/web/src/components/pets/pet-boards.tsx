"use client";

// The tables of the pet boards (#2592) at /leaderboards/pets.
import type {
	PetBoardId,
	PetBoardPet,
	PetLevelRow,
	PetRarestRow,
	PetSpeciesRow,
	PetsLeaderboard,
} from "@hype/contracts/pets/boards";
import { petPicture } from "@hype/contracts/pets/picture";
import { unusualLine } from "@hype/contracts/unusual-effects";

import { ItemTile } from "@/components/items/item-tile";
import { type Column, DataTable } from "@/components/stats/data-table";
import {
	mine,
	num,
	player,
	rank,
	useMySteamId,
} from "@/components/stats/leaderboard-tables";
import { formatNumber } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";

/** The picture, the name in the colour of the rarity, and what it is. */
function PetCell({ pet }: { pet: PetBoardPet }) {
	const { name, rarity, speciesName, unusual } = pet;
	const facts = [
		rarity,
		name ? speciesName : null,
		unusual ? unusualLine(unusual) : null,
	].filter(Boolean);
	return (
		<span className="flex min-w-0 items-center gap-2 max-sm:flex-col max-sm:items-start max-sm:gap-1">
			{/* The narrowest phones keep the room for the names and the score. */}
			<span className="shrink-0 max-[359px]:hidden">
				<ItemTile
					item={{
						image: petPicture({ name: speciesName }),
						itemId: null,
						name: speciesName,
						quality: rarity,
					}}
					preview={false}
					size={32}
					tooltip={false}
				/>
			</span>
			<span className="min-w-0">
				<span
					className="wrap-anywhere block font-medium"
					style={{ color: qualityTextColor(rarity) }}
				>
					{name || speciesName}
				</span>
				<span className="wrap-anywhere block text-muted-foreground text-xs">
					{facts.join(", ")}
				</span>
			</span>
		</span>
	);
}

const petColumn = <T extends { pet: PetBoardPet }>(): Column<T> => ({
	cell: (row) => <PetCell pet={row.pet} />,
	className: "max-w-48 whitespace-normal max-sm:max-w-28 max-[359px]:max-w-20",
	// The board is about the pet, so a phone shows it too.
	fit: "always",
	header: "Pet",
	id: "pet",
	sort: (row) => (row.pet.name || row.pet.speciesName).toLowerCase(),
	width: 112,
});

function LevelTable({ rows }: { rows: PetLevelRow[] }) {
	const me = useMySteamId();
	const columns: Column<PetLevelRow>[] = [
		rank(),
		player(me),
		petColumn(),
		{
			...num("level", "Level", (row: PetLevelRow) => row.level),
			// What the board is about: on every screen (#2949).
			fit: "always",
			width: 60,
		},
		{ ...num("xp", "Pet XP", (row: PetLevelRow) => row.xp), width: 80 },
	];
	return (
		<DataTable
			caption="Highest pet of each player"
			columns={columns}
			defaultSort={{ desc: false, id: "rank" }}
			empty="No pets to show yet."
			name="pets-level"
			pageSize={25}
			rowClassName={mine(me)}
			rowKey={(row) => row.player.steamId}
			rows={rows}
		/>
	);
}

function SpeciesTable({
	rows,
	total,
}: {
	rows: PetSpeciesRow[];
	total: number;
}) {
	const me = useMySteamId();
	const columns: Column<PetSpeciesRow>[] = [
		rank(),
		player(me),
		{
			...num(
				"found",
				"Species found",
				(row: PetSpeciesRow) => row.found,
				(found) => `${formatNumber(found ?? 0)} of ${formatNumber(total)}`
			),
			width: 110,
		},
	];
	return (
		<DataTable
			caption="Most species found"
			columns={columns}
			defaultSort={{ desc: false, id: "rank" }}
			empty="Nobody has found a pet yet."
			name="pets-species"
			pageSize={25}
			rowClassName={mine(me)}
			rowKey={(row) => row.player.steamId}
			rows={rows}
		/>
	);
}

function RarestTable({ rows }: { rows: PetRarestRow[] }) {
	const me = useMySteamId();
	const columns: Column<PetRarestRow>[] = [
		rank(),
		player(me),
		petColumn(),
		{
			...num(
				"odds",
				"Chance",
				(row: PetRarestRow) => row.oneIn,
				(oneIn) => `1 in ${formatNumber(oneIn ?? 0)}`
			),
			// What the board is about: on every screen (#2949).
			fit: "always",
			width: 90,
		},
	];
	return (
		<DataTable
			caption="Rarest pet of each player"
			columns={columns}
			defaultSort={{ desc: false, id: "rank" }}
			empty="No hatched pets to show yet."
			name="pets-rarest"
			pageSize={25}
			rowClassName={mine(me)}
			rowKey={(row) => row.player.steamId}
			rows={rows}
		/>
	);
}

/** The chosen one of the three boards. */
export function PetBoardTable({
	board,
	data,
}: {
	board: PetBoardId;
	data: PetsLeaderboard;
}) {
	if (board === "species") {
		return <SpeciesTable rows={data.species} total={data.speciesTotal} />;
	}
	return board === "rarest" ? (
		<RarestTable rows={data.rarest} />
	) : (
		<LevelTable rows={data.level} />
	);
}
