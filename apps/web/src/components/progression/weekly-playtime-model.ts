// Weekly playtime rewards on the site (#1206).

/** One item of a tier as a line: "2x Supply Drop Fragment". */
export const itemLine = (item: { name: string; qty: number }): string =>
	item.qty > 1 ? `${item.qty}x ${item.name}` : item.name;
