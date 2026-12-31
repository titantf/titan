// titan-supply: how often supply drops, supply chests, item boxes and searchable
// containers come (#381). A timed event of titan.tf makes supplies come more often: titan-seasonal
// (optional) says by how much, and without it the normal rate applies. One timer
// moves every wait on, faster while an event runs, so the start and the end of
// an event count at once and not from the next map.

#define RATE_TICK 10.0 // seconds

void Rate_Schedule()
{
	SupplyDrop_Schedule();
	BoostDrop_OnMapStart();
	SupplyChest_Schedule();
	Containers_Schedule();
	CreateTimer(RATE_TICK, Timer_SupplyRate, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** How strong a timed event effect is now, in percent of normal; 100 when it does not run or nobody can say. */
static int Rate_Effect(const char[] kind)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanSeasonal_EffectPercent") != FeatureStatus_Available)
	{
		return RATE_NORMAL;
	}
	return Rate_Percent(TitanSeasonal_EffectPercent(kind));
}

/** Item boxes: titan-seasonal's weekend rate, times a supply event. */
int Rate_ItemBoxes()
{
	return Rate_Both(Rate_Effect("itemBoxes"), Rate_Effect("supply"));
}

public Action Timer_SupplyRate(Handle timer)
{
	int percent = Rate_Effect("supply");
	SupplyDrop_Wait(RATE_TICK, percent);
	BoostDrop_Tick();
	SupplyChest_Wait(RATE_TICK, percent);
	Containers_Wait(RATE_TICK);
	return Plugin_Continue;
}
