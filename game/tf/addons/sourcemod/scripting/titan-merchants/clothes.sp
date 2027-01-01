// titan-merchants: what he wears (#6847). TF2's own items, the ones he wears on
// the website too (`items` of his look in merchants.json), each a prop on his
// bones, so it moves as he does and goes when he goes.

#define CLOTHES_ROOM 80 // free entities to leave for others: his clothes are the first to stay away, before his texts

/** His outfit on a prop that was just made. Returns how many pieces he wears. */
int Clothes_Wear(int who, int prop)
{
	int first = g_iMerchantClothes[who][0];
	int worn;
	while (worn < g_iMerchantClothes[who][1] && Titan_EntityRoom(TITAN_ENTITY_RESERVE + CLOTHES_ROOM)
		&& Spawn_Hold(who, prop, "titan_merchant_clothes", g_sMerchantClothes[first + worn]))
	{
		worn++;
	}
	if (worn > 0)
	{
		SetEntProp(prop, Prop_Send, "m_nBody", g_iMerchantBare[who]); // the first piece is his hat
	}
	return worn;
}
