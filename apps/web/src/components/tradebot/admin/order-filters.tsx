"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useState } from "react";
import type { OrderFilter } from "./admin-rules";
import { ORDER_STATUSES } from "./admin-rules";

const FILTERS: { label: string; value: OrderFilter }[] = [
	{ label: "All", value: "" },
	...[...ORDER_STATUSES, "stuck" as const].map((value) => ({
		label: value,
		value,
	})),
];

/** Status buttons and the code / SteamID64 / trade offer search of the orders tab. */
export function OrderFilters({
	filter,
	onFilter,
	onSearch,
}: {
	filter: OrderFilter;
	onFilter: (filter: OrderFilter) => void;
	onSearch: (search: string) => void;
}) {
	const [q, setQ] = useState("");
	return (
		<div className="flex flex-wrap items-center gap-2">
			{FILTERS.map(({ label, value }) => (
				<Button
					key={label}
					onClick={() => onFilter(value)}
					size="sm"
					variant={filter === value ? "default" : "outline"}
				>
					{label}
				</Button>
			))}
			<form
				className="ml-auto flex gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					onSearch(q.trim());
				}}
			>
				<Input
					aria-label="Search orders by code, SteamID64 or trade offer id"
					className="w-64"
					onChange={(e) => setQ(e.target.value)}
					placeholder="Code, SteamID64 or trade offer id"
					value={q}
				/>
				<Button size="sm" type="submit" variant="outline">
					Search
				</Button>
			</form>
		</div>
	);
}
