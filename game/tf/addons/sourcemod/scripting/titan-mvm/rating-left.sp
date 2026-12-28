// titan-mvm: what the waves still to come hold, for the goal contracts of titan-missions (#4444,
// titan/mission-left.inc). rating-load.sp reads the mission file, the sums are in rating-load-pure.sp.

ArrayList g_hLoadLeft;   // LoadLeft of each wave, null when the file could not be read

/** From RatingTimes_CreateNative (AskPluginLoad2). */
void Load_CreateNative()
{
	CreateNative("TitanMvm_MissionLeft", Native_MissionLeft);
}

/** titan/mission-left.inc. The wave that runs does not count: nobody knows how much of it is still to come. */
public any Native_MissionLeft(Handle plugin, int numParams)
{
	Load_Read();
	int wave = Mvm_CurrentWave();
	if (g_hLoadLeft == null || wave < 1)
	{
		return TITAN_LEFT_UNKNOWN;
	}
	int what = GetNativeCell(1);
	float left = Load_Left(g_hLoadLeft, g_bWaveActive ? wave + 1 : wave, what, GetNativeCell(2));
	if (what == TITAN_LEFT_TANK_HEALTH && Scale_Active())
	{
		left *= Scale_X1000Tank();
	}
	return Load_Whole(left);
}

/** Adds the Sentry Busters to the waves: "Mission" sections with "Objective DestroySentries". */
void Load_BusterMissions(KeyValues kv, ArrayList waves)
{
	char text[32];
	if (!kv.GotoFirstSubKey())
	{
		return;
	}
	do
	{
		kv.GetSectionName(text, sizeof(text));
		if (!StrEqual(text, "Mission", false))
		{
			continue;
		}
		kv.GetString("Objective", text, sizeof(text));
		if (!StrEqual(text, "DestroySentries", false))
		{
			continue;
		}
		int begin = kv.GetNum("BeginAtWave", 1);
		int length = kv.GetNum("RunForThisManyWaves", 0);
		float initial = kv.GetFloat("InitialCooldown");
		float cooldown = kv.GetFloat("CooldownTime");
		LoadLeft wave;
		for (int i = 0; i < waves.Length; i++)
		{
			waves.GetArray(i, wave);
			wave.busters += Load_Busters(i + 1, begin, length, initial, cooldown, wave.seconds);
			waves.SetArray(i, wave);
		}
	}
	while (kv.GotoNextKey());
	kv.GoBack();
}
