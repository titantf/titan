// Numbers and lists as a feed headline writes them (./system-post-describe.ts,
// ./moment-describe.ts).

/** Credit cents as dollars: "$5", "$182.4". */
export const money = (cents: number) =>
	`$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** Credit cents as a price: "$640", "$182.40". */
export const price = (cents: number) =>
	`$${(cents / 100).toLocaleString("en-US", {
		maximumFractionDigits: 2,
		minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
	})}`;

export const fmt = (n: number) => n.toLocaleString("en-US");

/** "1 item", "3 items". */
export const count = (n: number, noun: string) =>
	`${fmt(n)} ${noun}${n === 1 ? "" : "s"}`;

/** "Ana", "Ana and Bo", "Ana, Bo and Cy". */
export function listed(names: readonly string[]): string {
	const last = names.at(-1) ?? "";
	return names.length > 1
		? `${names.slice(0, -1).join(", ")} and ${last}`
		: last;
}
