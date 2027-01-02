// titan-infection: Infection's way to win for the humans (titantf/titan#378). Three samples lie on the map, only the
// scientists see their markers and can pick them up, and enough samples make the vaccine.

#define SAMPLES_OUT 3
#define SAMPLES_MODEL "models/props_halloween/flask_erlenmeyer.mdl"
#define SAMPLES_REACH 90.0
#define SAMPLES_HOVER 28.0
#define SAMPLES_MOVE_SECONDS 75    // nobody came: it goes to another place
#define SAMPLES_REPLACE_SECONDS 10 // a lost scientist is replaced after this
#define SAMPLES_MARK_SECONDS 4     // how often the markers are drawn again
#define SAMPLES_MARK_ID 37810      // and the next two

int g_iSamples;
int g_iSamplesNeeded;

static int s_iProp[SAMPLES_OUT] = { INVALID_ENT_REFERENCE, ... };
static bool s_bOut[SAMPLES_OUT];
static float s_flAt[SAMPLES_OUT][3];
static int s_iAge[SAMPLES_OUT];
static int s_iMissing; // seconds without enough scientists

/** Is there any place for a sample on this map? Asked before Infection starts. */
bool Samples_CanPlace()
{
	float at[3];
	return Samples_FindPlace(at);
}

void Samples_Precache()
{
	PrecacheModel(SAMPLES_MODEL, true);
}

void Samples_Start(int players)
{
	Samples_Clear();
	g_iSamplesNeeded = Rules_SamplesNeeded(players);
	s_iMissing = SAMPLES_REPLACE_SECONDS; // the first ones right away
	Samples_Tick();
}

void Samples_Clear()
{
	g_iSamples = 0;
	s_iMissing = 0;
	for (int i = 0; i < SAMPLES_OUT; i++)
	{
		Samples_Remove(i);
	}
}

/** Once a second in a round of Infection. */
void Samples_Tick()
{
	Samples_Staff();
	bool mark = g_iTimeLeft % SAMPLES_MARK_SECONDS == 0, placed = false;
	for (int i = 0; i < SAMPLES_OUT; i++)
	{
		if (s_bOut[i] && ++s_iAge[i] >= SAMPLES_MOVE_SECONDS)
		{
			Samples_Remove(i);
		}
		if (!s_bOut[i] && !placed)
		{
			placed = true; // one a second: a search for a place costs traces
			Samples_Place(i);
		}
		if (mark && s_bOut[i])
		{
			Samples_Mark(i);
		}
	}
}

/** Several times a second: has a scientist reached a sample? */
void Samples_Touch()
{
	float pos[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_Role[client] != InfectionRole_Scientist || !Inf_IsLivingHuman(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, pos);
		for (int i = 0; i < SAMPLES_OUT; i++)
		{
			if (s_bOut[i] && g_iSamples < g_iSamplesNeeded && GetVectorDistance(pos, s_flAt[i]) <= SAMPLES_REACH)
			{
				Samples_Remove(i);
				g_iSamples++;
				Inf_Sound(SOUND_SAMPLE);
				PrintToChatAll("\x01%sA scientist found a sample: %d of %d for the vaccine.", TITAN_TAG_TEXT_COLOR, g_iSamples, g_iSamplesNeeded);
			}
		}
	}
}

/** He is no scientist any more: his markers go away. */
void Samples_Forget(int client)
{
	for (int i = 0; i < SAMPLES_OUT; i++)
	{
		if (s_bOut[i])
		{
			Inf_Unmark(client, SAMPLES_MARK_ID + i);
		}
	}
}

/** The scientists' names for the HUD, "" without one. */
void Samples_Names(char[] out, int maxlen)
{
	out[0] = '\0';
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_Role[i] == InfectionRole_Scientist && Inf_IsLivingHuman(i))
		{
			Format(out, maxlen, "%s%s%N", out, out[0] == '\0' ? "" : ", ", i);
		}
	}
}

/** Enough scientists for the humans who are left? */
static void Samples_Staff()
{
	int scientists = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		scientists += g_Role[i] == InfectionRole_Scientist && Inf_IsLivingHuman(i) ? 1 : 0;
	}
	int wanted = Rules_Scientists(Inf_CountHumans());
	if (scientists >= wanted)
	{
		s_iMissing = 0;
		return;
	}
	if (++s_iMissing < SAMPLES_REPLACE_SECONDS)
	{
		return;
	}
	s_iMissing = 0;
	while (scientists < wanted && Samples_Promote())
	{
		scientists++;
	}
}

/** Makes a random living human a scientist; a bot only when there is no player, bots do not look for samples. */
static bool Samples_Promote()
{
	int chosen = 0, seen = 0;
	bool bot = true;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_Role[i] != InfectionRole_Human || !Inf_IsLivingHuman(i) || (IsFakeClient(i) && !bot))
		{
			continue;
		}
		if (bot && !IsFakeClient(i))
		{
			bot = false;
			seen = 0;
		}
		if (GetRandomInt(0, seen++) == 0)
		{
			chosen = i;
		}
	}
	if (chosen == 0)
	{
		return false;
	}
	g_Role[chosen] = InfectionRole_Scientist;
	PrintToChat(chosen, "%sYou are a scientist: collect the marked samples for the vaccine.", TITAN_PLAIN);
	PrintCenterText(chosen, "You are a scientist!");
	for (int i = 0; i < SAMPLES_OUT; i++)
	{
		if (s_bOut[i])
		{
			Inf_Mark(chosen, SAMPLES_MARK_ID + i, s_flAt[i], 24.0, float(SAMPLES_MARK_SECONDS) + 1.5, "Sample");
		}
	}
	return true;
}

static bool Samples_FindPlace(float at[3])
{
	TitanSpotOptions opt;
	opt.Init();
	opt.minSpacing = 600.0;
	opt.objectiveClear = 128.0;
	opt.side = TitanSpotSide_Any;
	float spots[1][3];
	TitanSpotSource sources[1];
	if (TitanSpots_Find(spots, sources, opt) < 1)
	{
		// A small map: the next one may lie closer to the last ones and to the players.
		opt.minSpacing = 0.0;
		opt.playerClear = 128.0;
		if (TitanSpots_Find(spots, sources, opt) < 1)
		{
			return false;
		}
	}
	at = spots[0];
	return true;
}

static void Samples_Place(int index)
{
	float at[3];
	if (!Titan_CanSpawnEntity() || !Samples_FindPlace(at))
	{
		return; // tried again next second
	}
	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop == -1)
	{
		return;
	}
	at[2] += SAMPLES_HOVER;
	DispatchKeyValue(prop, "targetname", "titan_infection_sample");
	DispatchKeyValue(prop, "model", SAMPLES_MODEL);
	DispatchKeyValue(prop, "modelscale", "1.6");
	DispatchKeyValue(prop, "solid", "0");
	DispatchKeyValue(prop, "disableshadows", "1");
	TeleportEntity(prop, at, NULL_VECTOR, NULL_VECTOR);
	if (!DispatchSpawn(prop))
	{
		RemoveEntity(prop);
		return;
	}
	float turn[3];
	turn[1] = 90.0;
	SetEntityMoveType(prop, MOVETYPE_NOCLIP);
	SetEntPropVector(prop, Prop_Data, "m_vecAngVelocity", turn);
	s_iProp[index] = EntIndexToEntRef(prop);
	s_flAt[index] = at;
	s_iAge[index] = 0;
	s_bOut[index] = true;
	Samples_Mark(index);
}

static void Samples_Remove(int index)
{
	int prop = EntRefToEntIndex(s_iProp[index]);
	if (prop != INVALID_ENT_REFERENCE && prop > MaxClients)
	{
		RemoveEntity(prop);
	}
	s_iProp[index] = INVALID_ENT_REFERENCE;
	if (!s_bOut[index])
	{
		return;
	}
	s_bOut[index] = false;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_Role[i] == InfectionRole_Scientist && IsClientInGame(i))
		{
			Inf_Unmark(i, SAMPLES_MARK_ID + index);
		}
	}
}

static void Samples_Mark(int index)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_Role[i] == InfectionRole_Scientist && Inf_IsLivingHuman(i))
		{
			Inf_Mark(i, SAMPLES_MARK_ID + index, s_flAt[index], 24.0, float(SAMPLES_MARK_SECONDS) + 1.5, "Sample");
		}
	}
}
