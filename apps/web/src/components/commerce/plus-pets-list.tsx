import { Badge } from "@hype/ui/components/badge";
import { FREE_PETS, PLUS_PETS } from "./plus-pets";

const GROUPS = [
	{ about: "For everyone.", names: FREE_PETS, plus: false, title: "Free" },
	{
		about: "Yours while you have Titan+. Your choice stays saved if it ends.",
		names: PLUS_PETS,
		plus: true,
		title: "Titan+",
	},
] as const;

/** Every pet of !pets in two lists, free and Titan+ (#1444). */
export function PetLists() {
	return (
		<div className="space-y-4">
			<p className="text-muted-foreground text-sm">
				Type <code>!pets</code> on a server to adopt one.
			</p>
			{GROUPS.map(({ about, names, plus, title }) => (
				<section className="rounded-lg bg-tint p-4" key={title}>
					<h3 className="flex items-center gap-2 font-medium">
						{title}
						<Badge variant={plus ? "plus" : "secondary"}>{names.length}</Badge>
					</h3>
					<p className="mt-1 text-muted-foreground text-sm">{about}</p>
					<ul className="mt-3 flex flex-wrap gap-1.5">
						{names.map((name) => (
							<li key={name}>
								<Badge variant="outline">{name}</Badge>
							</li>
						))}
					</ul>
				</section>
			))}
		</div>
	);
}
