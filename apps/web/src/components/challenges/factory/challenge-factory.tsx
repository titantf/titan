"use client";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

import type { FactoryOptions } from "../types";
import { CreateChallengeForm } from "./challenge-form";
import { PackList } from "./pack-list";
import { CreateSetForm } from "./set-form";
import { OPTIONS_KEY, Panel } from "./shared";

export function ChallengeFactory({ initial }: { initial: FactoryOptions }) {
	const options = useQuery({
		initialData: initial,
		queryFn: () => api.get<FactoryOptions>("/api/challenges/factory"),
		queryKey: OPTIONS_KEY,
	}).data;
	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<Panel
				description="A pack contains a set of challenges. Create a pack first before creating your challenges."
				title="Create a challenge pack"
			>
				<CreateSetForm options={options} />
			</Panel>
			<Panel
				description="There can be many challenges in one pack. Ideally, do not exceed 10."
				title="Create a challenge"
			>
				<CreateChallengeForm key={options.sets.length} options={options} />
			</Panel>
			<div className="min-w-0 lg:col-span-2">
				<Panel
					description={
						options.isRoot
							? "All packs. Root packs are created disabled: switch them on when ready."
							: "Packs you host."
					}
					title="Packs"
				>
					<PackList options={options} />
				</Panel>
			</div>
		</div>
	);
}
