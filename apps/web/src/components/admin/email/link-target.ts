/**
 * The member a rule is linked to: the picked one while they can still take it,
 * else the first of the list. The list changes while the page is open: a
 * member who got an address is no longer in it.
 */
export const linkTarget = (
	members: readonly { id: string }[],
	picked: string | null
): string =>
	(members.find((member) => member.id === picked) ?? members[0])?.id ?? "";
