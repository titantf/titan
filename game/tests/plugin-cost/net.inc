// What a server sends to its players, for the scenes of game/tests/plugin-cost.sh; scenes.sp includes it.
//
//   pcs_net <seconds>    counts for so long the sounds, effects and texts that go out, and says which they are
//
// A player gets an update every server frame. TF2 puts only so many sounds and effects into one
// (its two limits are printed with the count, -1 when it has none by that name), so the most in one update matters as much as how many there are. Bots have no connection: the bytes
// of the world itself are not in here, and what a plugin sends to people only is counted where bots pass as people.

#define NET_SOUNDS 0
#define NET_EFFECTS 1
#define NET_TEXTS 2
#define NET_KINDS 3
#define NET_TOP 6

static const char s_sNetKinds[NET_KINDS][] = { "sounds", "effects", "texts" };
static const char s_sNetEffects[][] = {
	"TFParticleEffect", "TFExplosion", "TFBlood", "EffectDispatch", "PlayerAnimEvent", "Player Decal", "BSP Decal", "World Decal",
	"Entity Decal", "Fire Bullets", "Dynamic Light", "BeamPoints", "BeamRing", "BeamRingPoint", "BeamFollow", "BeamLaser", "Explosion",
	"Sparks", "Smoke", "Dust", "MuzzleFlash", "Metal Sparks", "Energy Splash", "Armor Ricochet", "GlowSprite"
};

bool g_bNet;
bool g_bNetEffect[sizeof(s_sNetEffects)];
bool g_bNetText[256];
StringMap g_hNetNames[NET_KINDS];
int g_iNetSent[NET_KINDS], g_iNetBytes;
int g_iNetTick[NET_KINDS], g_iNetNow[NET_KINDS][MAXPLAYERS + 1], g_iNetMost[NET_KINDS];

void Net_OnPluginStart()
{
	for (int kind = 0; kind < NET_KINDS; kind++)
	{
		g_hNetNames[kind] = new StringMap();
	}
	RegServerCmd("pcs_net", Command_Net);
}

Action Command_Net(int args)
{
	int seconds = GetCmdArgInt(1);
	if (g_bNet || seconds <= 0)
	{
		return Plugin_Handled;
	}
	g_bNet = true;
	g_iNetBytes = 0;
	for (int kind = 0; kind < NET_KINDS; kind++)
	{
		g_hNetNames[kind].Clear();
		g_iNetSent[kind] = 0;
		g_iNetTick[kind] = 0;
		g_iNetMost[kind] = 0;
	}
	AddNormalSoundHook(Net_OnSound);
	AddAmbientSoundHook(Net_OnAmbient);
	for (int i = 0; i < sizeof(s_sNetEffects); i++) // in a call of its own: a name this game lacks ends only that one
	{
		Call_StartFunction(null, Net_HookEffect);
		Call_PushCell(i);
		Call_Finish();
	}
	char name[64];
	for (int i = 0; i < sizeof(g_bNetText); i++)
	{
		g_bNetText[i] = GetUserMessageName(view_as<UserMsg>(i), name, sizeof(name));
		if (g_bNetText[i])
		{
			HookUserMessage(view_as<UserMsg>(i), Net_OnText);
		}
	}
	CreateTimer(float(seconds), Net_Counted, seconds);
	return Plugin_Handled;
}

void Net_HookEffect(int i)
{
	g_bNetEffect[i] = false;
	AddTempEntHook(s_sNetEffects[i], Net_OnEffect);
	g_bNetEffect[i] = true;
}

/** One more of `kind` in the update of this player. */
void Net_One(int kind, int client)
{
	int tick = GetGameTickCount();
	if (g_iNetTick[kind] != tick)
	{
		g_iNetTick[kind] = tick;
		for (int i = 1; i <= MaxClients; i++)
		{
			g_iNetNow[kind][i] = 0;
		}
	}
	if (++g_iNetNow[kind][client] > g_iNetMost[kind])
	{
		g_iNetMost[kind] = g_iNetNow[kind][client];
	}
}

void Net_Sent(int kind, const char[] name, int players)
{
	int before;
	g_hNetNames[kind].GetValue(name, before);
	g_hNetNames[kind].SetValue(name, before + players);
	g_iNetSent[kind] += players;
}

Action Net_OnSound(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH], int &entity, int &channel, float &volume, int &level, int &pitch, int &flags, char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	for (int i = 0; i < numClients; i++)
	{
		Net_One(NET_SOUNDS, clients[i]);
	}
	Net_Sent(NET_SOUNDS, sample, numClients);
	return Plugin_Continue;
}

/** A sound of the map goes to everybody. */
Action Net_OnAmbient(char sample[PLATFORM_MAX_PATH], int &entity, float &volume, int &level, int &pitch, float pos[3], int &flags, float &delay)
{
	int players = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Net_One(NET_SOUNDS, client);
			players++;
		}
	}
	Net_Sent(NET_SOUNDS, sample, players);
	return Plugin_Continue;
}

Action Net_OnEffect(const char[] te_name, const int[] Players, int numClients, float delay)
{
	for (int i = 0; i < numClients; i++)
	{
		Net_One(NET_EFFECTS, Players[i]);
	}
	Net_Sent(NET_EFFECTS, te_name, numClients);
	return Plugin_Continue;
}

Action Net_OnText(UserMsg msg_id, BfRead msg, const int[] players, int playersNum, bool reliable, bool init)
{
	char name[64];
	GetUserMessageName(msg_id, name, sizeof(name));
	for (int i = 0; i < playersNum; i++)
	{
		Net_One(NET_TEXTS, players[i]);
	}
	Net_Sent(NET_TEXTS, name, playersNum);
	g_iNetBytes += playersNum * msg.BytesLeft;
	return Plugin_Continue;
}

Action Net_Counted(Handle timer, int seconds)
{
	RemoveNormalSoundHook(Net_OnSound);
	RemoveAmbientSoundHook(Net_OnAmbient);
	for (int i = 0; i < sizeof(s_sNetEffects); i++)
	{
		if (g_bNetEffect[i])
		{
			RemoveTempEntHook(s_sNetEffects[i], Net_OnEffect);
		}
	}
	for (int i = 0; i < sizeof(g_bNetText); i++)
	{
		if (g_bNetText[i])
		{
			UnhookUserMessage(view_as<UserMsg>(i), Net_OnText);
		}
	}
	g_bNet = false;
	int players = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		players += IsClientInGame(client) ? 1 : 0;
	}
	float all = float(seconds * (players > 0 ? players : 1));
	PrintToServer("PCS net: each of %d players gets a second: %.1f sounds, %.1f effects, %.1f texts of %.0f bytes together", players,
		float(g_iNetSent[NET_SOUNDS]) / all, float(g_iNetSent[NET_EFFECTS]) / all, float(g_iNetSent[NET_TEXTS]) / all, float(g_iNetBytes) / all);
	PrintToServer("PCS net: at most in one update of a player: %d sounds (limit %d), %d effects (limit %d), %d texts",
		g_iNetMost[NET_SOUNDS], Net_Limit("sv_multiplayer_maxsounds"), g_iNetMost[NET_EFFECTS], Net_Limit("sv_multiplayer_maxtempentities"), g_iNetMost[NET_TEXTS]);
	for (int kind = 0; kind < NET_KINDS; kind++)
	{
		Net_SayTop(kind, all);
	}
	return Plugin_Stop;
}

int Net_Limit(const char[] name)
{
	ConVar limit = FindConVar(name);
	return limit == null ? -1 : limit.IntValue;
}

/** The names of `kind` that went out most; they leave the list. */
void Net_SayTop(int kind, float all)
{
	char name[PLATFORM_MAX_PATH], top[PLATFORM_MAX_PATH];
	for (int n = 0; n < NET_TOP; n++)
	{
		int most = 0, sent;
		StringMapSnapshot names = g_hNetNames[kind].Snapshot();
		for (int i = 0; i < names.Length; i++)
		{
			names.GetKey(i, name, sizeof(name));
			if (g_hNetNames[kind].GetValue(name, sent) && sent > most)
			{
				most = sent;
				strcopy(top, sizeof(top), name);
			}
		}
		delete names;
		if (!most)
		{
			return;
		}
		PrintToServer("PCS net: %s, %.2f a second to each: %s", s_sNetKinds[kind], float(most) / all, top);
		g_hNetNames[kind].Remove(top);
	}
}
