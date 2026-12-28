/** A choice of the address that a filter's list does not have stays to be seen. */
export const withPicked = (
	options: { label: string; value: string }[],
	picked: string,
	label: string
) =>
	picked && !options.some(({ value }) => value === picked)
		? [...options, { label, value: picked }]
		: options;
