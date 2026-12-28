// titan-consumables: the items that would knock down pins in Bowling (#3900).
// No game natives here: tests/test-titan-consumables-modes.sp tests it.

/** The item hurts the other team by itself, or brings somebody who does: a boss, zombies, bots, a legend. */
static bool Bowling_Hurts(const char[] fn)
{
	return StrEqual(fn, "Item_Nuke") || StrEqual(fn, "Item_Armageddon") || StrEqual(fn, "Item_ThanosSnap")
		|| StrEqual(fn, "Item_NecroSmashAll") || StrEqual(fn, "Item_BlackHole") || StrEqual(fn, "Item_ChainLightning")
		|| StrEqual(fn, "Item_MeteorShower") || StrEqual(fn, "Item_SpellCaller") || StrEqual(fn, "Item_CallOfSentry")
		|| StrEqual(fn, "Item_MiniMonoculus") || StrEqual(fn, "Item_MonoculusEgg") || StrEqual(fn, "Item_MerasmusEgg")
		|| StrEqual(fn, "Item_HorsemannEgg") || StrEqual(fn, "Item_SaxtonHaleEgg") || StrEqual(fn, "Item_SkeletonHordeEgg")
		|| StrEqual(fn, "Item_ZombieHordeEgg") || StrEqual(fn, "Item_GraveSurprise") || StrEqual(fn, "Item_BotSpawner")
		|| StrEqual(fn, "Item_BeHorsemann") || StrEqual(fn, "Item_BeMerasmus") || StrEqual(fn, "Item_BeSaxtonHale")
		|| StrContains(fn, "Item_LegendEgg") == 0 || StrContains(fn, "Item_BeLegend") == 0;
}

/**
 * The pins are bots of the other team, and every pin that falls counts for whoever bowls. The alley of the
 * Idle server has another server type: there the Bowling plugin protects the pins itself.
 */
bool Bowling_Stops(const char[] serverType, const char[] fn)
{
	return StrEqual(serverType, "Bowling") && Bowling_Hurts(fn);
}
