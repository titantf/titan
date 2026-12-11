import { BirthdayCake } from "./cake";

/** Top of the gift shop when it was opened from someone's birthday. */
export function BirthdayGiftNote({ name }: { name: string }) {
	return (
		<div className="bday-note mb-6 flex items-center gap-3 rounded-2xl border px-4 py-3">
			<BirthdayCake size={36} />
			<p className="min-w-0 text-sm">
				<span className="font-semibold">It's {name}'s birthday.</span>{" "}
				<span className="text-muted-foreground">
					Pick a Titan+ pass or a gift card below and it goes straight to them.
				</span>
			</p>
		</div>
	);
}
