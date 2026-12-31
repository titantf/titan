// titan-supply: the extra supply drops of a server with a high boost level (titantf/titan#6311).
// titan.tf says how many an hour (`boosts.server.dropsPerHour` of the bootstrap); 0 is none. They
// come on top of the scheduled ones, under the same conditions, but without their coin toss: a
// drop that is due waits until there are enough players, a running round and room for it.

/** Unix time of the next one. A convar keeps it over a map change and a reload of the plugin. */
static ConVar s_cvNext;
static int s_iTries;

void BoostDrop_Init()
{
	s_cvNext = CreateConVar("titan_supply_boost_next", "0",
		"Unix time of the next supply drop of the server's boost level, 0 = none. Set by the plugin.", FCVAR_DONTRECORD);
}

void BoostDrop_OnMapStart()
{
	s_iTries = 0;
}

/** Every RATE_TICK (rate.sp). */
void BoostDrop_Tick()
{
	int perHour;
	if (!g_bApi || !TitanAPI_GetServerInt("boosts.server.dropsPerHour", perHour))
	{
		return; // nobody can say now: the wait stays
	}
	int now = GetTime();
	int next = Rate_BoostNext(s_cvNext.IntValue, now, perHour);
	if (next != s_cvNext.IntValue)
	{
		s_cvNext.SetInt(next);
	}
	if (next == 0 || now < next || Util_IsFarmMode() || Util_IsDodgeball() || !Util_IsRoundActive()
		|| Titan_CountPlayers() < MINPLAYERS_SPECIALSPAWN || SupplyDrop_Current() != -1)
	{
		return;
	}
	float spot[3];
	if (!Spots_PickDrop(spot, s_iTries >= BOOSTDROP_PATIENT_TRIES) || !SupplyDrop_Launch(spot, "boost level"))
	{
		s_iTries++;
		return;
	}
	s_iTries = 0;
	s_cvNext.SetInt(Rate_BoostNext(0, now, perHour));
	Titan_PrintToChatAll("This supply drop comes from the server's boost level. Type !boosts to see it.");
}
