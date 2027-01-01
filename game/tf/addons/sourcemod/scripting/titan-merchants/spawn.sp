// titan-merchants: on and off the map. One new spot a map for each, from the
// shared finder (titan/spots.inc); after a round cleared the map he is back on
// the same one.

#define SPAWN_FIRST_SECONDS 10.0  // the map and titan-modes have settled
#define SPAWN_WALK_SECONDS 20.0   // the finder learns where players can walk
#define SPAWN_AGAIN_SECONDS 45.0
#define SPAWN_TRIES 3
#define SPAWN_CANDIDATES 12       // some lie on the payload's way
#define SPAWN_APART 400.0
#define SPAWN_BACK_SECONDS 2.0
#define SPAWN_NO_ROOM_SECONDS 30.0
#define SPAWN_POSES 24

static Handle s_Plan;
static bool s_Walked;
static int s_Tries;
static char s_Told[128]; // the last reason in the log

void Spawn_MapStart()
{
	delete s_Plan; // titan-modes may have told the mode before this
	Spawn_Forget();
	Spawn_Plan(SPAWN_FIRST_SECONDS);
}

/** The map takes its entities and the timer along. */
void Spawn_MapEnd()
{
	Spawn_Forget();
}

static void Spawn_Forget()
{
	s_Plan = null;
	s_Walked = false;
	s_Tries = 0;
	s_Told[0] = '\0';
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		Spawn_Clear(who);
	}
}

static void Spawn_Clear(int who)
{
	g_Merchant[who].out = false;
	g_Merchant[who].egg = false;
	g_Merchant[who].toldGone = false;
	g_Merchant[who].head = 0.0;
	g_Merchant[who].turning = false;
	g_Merchant[who].looksAt = 0;
	g_Merchant[who].prop = INVALID_ENT_REFERENCE;
	g_Merchant[who].backAt = 0.0;
	g_Merchant[who].quietUntil = 0.0;
	g_Merchant[who].voiceAt = 0.0;
	g_Merchant[who].hoverAt = 0.0;
	g_Merchant[who].pokes = 0;
	g_Merchant[who].pokedAt = 0.0;
}

static void Spawn_Plan(float seconds)
{
	delete s_Plan;
	s_Plan = CreateTimer(seconds, Timer_Place, _, TIMER_FLAG_NO_MAPCHANGE);
}

/** A setting or the mode changed: off the map, or back on it. */
void Spawn_Check()
{
	char why[128];
	if (!Spawn_Allowed(why, sizeof(why)))
	{
		if (Spawn_AnyOut())
		{
			Spawn_RemoveAll(why);
		}
		return; // a plan that is still open asks again and logs the reason
	}
	if (s_Plan == null && !Spawn_AnyOut())
	{
		s_Tries = 0;
		Spawn_Plan(SPAWN_FIRST_SECONDS);
	}
}

bool Spawn_AnyOut()
{
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		if (g_Merchant[who].out)
		{
			return true;
		}
	}
	return false;
}

/** False with the reason for the log. */
static bool Spawn_Allowed(char[] why, int maxlen)
{
	if (!g_cvEnabled.BoolValue)
	{
		strcopy(why, maxlen, "titan_merchants is 0");
		return false;
	}
	if (GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") != FeatureStatus_Available)
	{
		strcopy(why, maxlen, "titan-modes is not loaded, so the mode is not known");
		return false;
	}
	char mode[64], list[448];
	TitanMode_GetId(mode, sizeof(mode));
	g_cvModes.GetString(list, sizeof(list));
	bool mvm = Titan_IsMvM();
	if (!Merchants_ModeOk(mvm, mode, list))
	{
		FormatEx(why, maxlen, "not in this mode (\"%s\", Mann vs. Machine %s)", mode[0] == '\0' ? "normal" : mode, mvm ? "yes" : "no");
		return false;
	}
	return true;
}

/** The same reason goes to the log once a map. */
static void Spawn_Tell(const char[] why)
{
	if (StrEqual(why, s_Told))
	{
		return;
	}
	strcopy(s_Told, sizeof(s_Told), why);
	char map[64];
	GetCurrentMap(map, sizeof(map));
	LogMessage("[merchants] No merchants on %s: %s", map, why);
}

public Action Timer_Place(Handle timer)
{
	s_Plan = null;
	char why[128];
	if (!Spawn_Allowed(why, sizeof(why)))
	{
		Spawn_Tell(why);
		return Plugin_Stop;
	}
	if (!s_Walked)
	{
		s_Walked = true;
		TitanSpots_OnMapStart();
		Spawn_Plan(SPAWN_WALK_SECONDS);
		return Plugin_Stop;
	}
	s_Tries++;
	if (Spawn_Place() < MERCHANT_COUNT && s_Tries < SPAWN_TRIES)
	{
		Spawn_Plan(SPAWN_AGAIN_SECONDS);
	}
	return Plugin_Stop;
}

/** Everybody who has no place yet gets one. Returns how many stand on the map. */
static int Spawn_Place()
{
	TitanSpotOptions opt;
	opt.Init();
	opt.count = SPAWN_CANDIDATES;
	opt.minSpacing = SPAWN_APART;
	opt.side = TitanSpotSide_Any;
	opt.maxTries = 128;
	opt.remember = false;
	float spots[SPAWN_CANDIDATES][3];
	TitanSpotSource sources[SPAWN_CANDIDATES];
	int found = TitanSpots_Find(spots, sources, opt);
	char line[512];
	TitanSpots_Summary("merchants", found, SPAWN_CANDIDATES, sources, line, sizeof(line));
	LogMessage("%s", line);

	TitanTrack_Read();
	int next, track, standing;
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		while (!g_Merchant[who].out && next < found)
		{
			float at[3];
			at = spots[next++];
			if (TitanTrack_Near(at))
			{
				track++;
				continue;
			}
			if (Spawn_Crowded(at))
			{
				continue;
			}
			if (!Titan_CanSpawnEntity())
			{
				Spawn_Tell("too few free entities on the server");
				next = found; // no more spots in this try
				break;
			}
			g_Merchant[who].at = at;
			g_Merchant[who].yaw = Spawn_Yaw(at);
			g_Merchant[who].feet = g_Merchant[who].yaw;
			g_Merchant[who].out = Spawn_Put(who);
		}
		if (g_Merchant[who].out)
		{
			standing++;
		}
	}
	if (standing < MERCHANT_COUNT)
	{
		LogMessage("[merchants] %d of %d have a place (%d spots, %d of them on the payload's track), try %d of %d",
			standing, MERCHANT_COUNT, found, track, s_Tries, SPAWN_TRIES);
	}
	if (standing > 0)
	{
		Talk_Watch();
		Look_Start();
	}
	return standing;
}

/** Too close to a merchant who already stands, from an earlier try. */
static bool Spawn_Crowded(const float at[3])
{
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		if (g_Merchant[who].out && GetVectorDistance(at, g_Merchant[who].at) < SPAWN_APART)
		{
			return true;
		}
	}
	return false;
}

/** He looks where there is the most room, not at a wall. */
static float Spawn_Yaw(const float at[3])
{
	float eyes[3], angles[3], hit[3];
	eyes = at;
	eyes[2] += 64.0;
	float best = -1.0, yaw;
	float turn = GetRandomFloat(0.0, 45.0);
	for (int i = 0; i < 8; i++)
	{
		angles[1] = turn + float(i) * 45.0 - 180.0;
		TR_TraceRayFilter(eyes, angles, MASK_SOLID, RayType_Infinite, TitanSpots_TraceWorld);
		TR_GetEndPosition(hit);
		float room = GetVectorDistance(eyes, hit);
		if (room > 600.0)
		{
			room = 600.0; // far enough: the first of these wins
		}
		if (room > best)
		{
			best = room;
			yaw = angles[1];
		}
	}
	return yaw;
}

/** The prop on his spot, with the weapon and the skin of now. */
static bool Spawn_Put(int who)
{
	char model[PLATFORM_MAX_PATH], idle[32], map[64];
	bool egg = g_Merchant[who].egg;
	FormatEx(model, sizeof(model), "models/player/%s.mdl", g_sMerchantClass[who]);
	FormatEx(idle, sizeof(idle), "stand_%s", egg ? g_sMerchantEggHeld[who] : g_sMerchantHeld[who]);
	PrecacheModel(model, true);
	int prop = CreateEntityByName("prop_dynamic_override");
	if (prop == -1)
	{
		LogMessage("[merchants] %s: the server gave no entity", g_sMerchantName[who]);
		return false;
	}
	float angles[3];
	angles[1] = g_Merchant[who].feet;
	DispatchKeyValue(prop, "targetname", "titan_merchant");
	DispatchKeyValue(prop, "model", model);
	DispatchKeyValue(prop, "solid", "0");
	DispatchKeyValue(prop, "DefaultAnim", idle);
	TeleportEntity(prop, g_Merchant[who].at, angles, NULL_VECTOR);
	if (!DispatchSpawn(prop))
	{
		RemoveEntity(prop);
		return false;
	}
	SetEntProp(prop, Prop_Data, "m_takedamage", 0);
	SetEntProp(prop, Prop_Send, "m_nSkin", g_iMerchantSkin[who][egg ? 1 : 0]);
	SetVariantString(idle);
	AcceptEntityInput(prop, "SetDefaultAnimation");
	SetVariantString(idle);
	AcceptEntityInput(prop, "SetAnimation");
	Spawn_Straight(prop);
	Look_Show(who, prop);
	g_Merchant[who].prop = EntIndexToEntRef(prop);
	g_Merchant[who].backAt = 0.0;
	g_Merchant[who].toldGone = false;
	bool armed = Spawn_Arm(who, prop);
	int texts = Sign_Hang(who, prop);
	int clothes = Clothes_Wear(who, prop); // last: the first to stay away when entities are short
	GetCurrentMap(map, sizeof(map));
	LogMessage("[merchants] %s stands at %.0f %.0f %.0f on %s (%s, sequence %d, weapon %s, text %d of %d, clothes %d of %d, voice %d of %d)", g_sMerchantName[who],
		g_Merchant[who].at[0], g_Merchant[who].at[1], g_Merchant[who].at[2], map, idle,
		GetEntProp(prop, Prop_Send, "m_nSequence"), armed ? "yes" : "no", texts, MERCHANT_SIGN_PARTS, clothes, g_iMerchantClothes[who][1],
		Voice_Ready(who), Voice_Count(who));
	return true;
}

/** A pose of 0 on the wire is not its middle: he would look at the floor, turned to one side. */
static void Spawn_Straight(int prop)
{
	SetVariantString("for(local i=0;i<24;i++)self.SetPoseParameter(i,0.0);");
	AcceptEntityInput(prop, "RunScriptCode");
	for (int i = 0; i < SPAWN_POSES; i++)
	{
		float pose = GetEntPropFloat(prop, Prop_Send, "m_flPoseParameter", i);
		if (!(pose >= 0.0 && pose <= 1.0))
		{
			SetEntPropFloat(prop, Prop_Send, "m_flPoseParameter", 0.0, i);
		}
	}
}

/** His weapon, on the bone of his hand. He stands there without it when that fails. */
static bool Spawn_Arm(int who, int prop)
{
	char model[PLATFORM_MAX_PATH];
	Merchants_Weapon(g_sMerchantClass[who], g_Merchant[who].egg ? g_sMerchantEggHeld[who] : g_sMerchantHeld[who], model, sizeof(model));
	return model[0] != '\0' && Titan_CanSpawnEntity() && Spawn_Hold(who, prop, "titan_merchant_weapon", model);
}

/** Something on his bones, in the skin of his team. */
bool Spawn_Hold(int who, int prop, const char[] name, const char[] model)
{
	if (!FileExists(model, true))
	{
		return false;
	}
	PrecacheModel(model, true);
	int part = CreateEntityByName("prop_dynamic_override");
	if (part == -1)
	{
		return false;
	}
	DispatchKeyValue(part, "targetname", name);
	DispatchKeyValue(part, "model", model);
	DispatchKeyValue(part, "solid", "0");
	TeleportEntity(part, g_Merchant[who].at, NULL_VECTOR, NULL_VECTOR);
	if (!DispatchSpawn(part))
	{
		RemoveEntity(part);
		return false;
	}
	SetEntProp(part, Prop_Send, "m_nSkin", g_iMerchantSkin[who][g_Merchant[who].egg ? 1 : 0]);
	Titan_MergeOnto(prop, part, 0x201); // EF_BONEMERGE | EF_PARENT_ANIMATES; it goes when he goes
	return true;
}

/** His easter egg goes on or off: the same spot, another weapon or team. */
void Spawn_Change(int who)
{
	Spawn_Take(who);
	g_Merchant[who].egg = !g_Merchant[who].egg;
	if (!Spawn_Put(who))
	{
		g_Merchant[who].backAt = GetGameTime() + SPAWN_BACK_SECONDS;
	}
}

/** Is he there? A new round clears the map: he goes back to the same spot. */
bool Spawn_Stands(int who, float now)
{
	if (EntRefToEntIndex(g_Merchant[who].prop) != INVALID_ENT_REFERENCE)
	{
		return true;
	}
	if (g_Merchant[who].backAt == 0.0)
	{
		g_Merchant[who].backAt = now + SPAWN_BACK_SECONDS;
		return false;
	}
	if (now < g_Merchant[who].backAt)
	{
		return false;
	}
	if (Titan_CanSpawnEntity() && Spawn_Put(who))
	{
		return true;
	}
	g_Merchant[who].backAt = now + SPAWN_NO_ROOM_SECONDS;
	if (!g_Merchant[who].toldGone)
	{
		g_Merchant[who].toldGone = true;
		LogMessage("[merchants] %s is not back yet: too few free entities on the server", g_sMerchantName[who]);
	}
	return false;
}

static void Spawn_Take(int who)
{
	int prop = EntRefToEntIndex(g_Merchant[who].prop);
	if (prop != INVALID_ENT_REFERENCE && prop > MaxClients)
	{
		RemoveEntity(prop); // and with it what hangs on it: the weapon, the clothes, the texts
	}
	g_Merchant[who].prop = INVALID_ENT_REFERENCE;
}

void Spawn_RemoveAll(const char[] why)
{
	delete s_Plan;
	if (!Spawn_AnyOut())
	{
		return;
	}
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		Spawn_Take(who);
		Spawn_Clear(who);
	}
	LogMessage("[merchants] Off the map: %s", why);
}
