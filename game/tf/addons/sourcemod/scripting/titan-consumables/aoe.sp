// titan-consumables: area consumables (legacy consumable/{pandorascamp,
// magiccircle,abyssbreak,anomaly,beastsoul,eternalmidnight}.sp). The six
// legacy files were copies of one template; they are one data table here.
// A flag prop is planted at the player's feet with a ground ring and a
// vertical ring; every `rate` seconds players inside `radius` get the
// effect, for `duration` seconds. One active field per kind and player.

enum AoeEffect
{
	AoeEffect_HealRadius = 0,   // RadiusHealOnDamage + InHealRadius
	AoeEffect_SpeedBoost,       // HalloweenSpeedBoost
	AoeEffect_RobotRadiowave,   // MVMBotRadiowave on bots (MvM only)
	AoeEffect_LowGravity,       // gravity 0.1 inside, 1.0 outside
	AoeEffect_Giant,            // HalloweenGiant
	AoeEffect_Stealth           // Stealthed
}

enum struct AoeKind
{
	char func[32];
	char model[96];
	char modelScale[8];
	char sound[96];        // "" = Beast Soul random scream
	float radius;
	float rate;
	float duration;
	int color[4];
	bool invisibleModel;   // Eternal Midnight: models/error.mdl rendered transparent
	AoeEffect effect;
}

#define AOE_KINDS 6

static AoeKind s_Kinds[AOE_KINDS];
static Handle s_hTimer[MAXPLAYERS + 1][AOE_KINDS];
static int s_iFlag[MAXPLAYERS + 1][AOE_KINDS];

static void Aoe_Define(int i, const char[] fn, const char[] model, const char[] scale, const char[] sound,
                       float radius, float rate, float duration, int r, int g, int b, int a, bool invisible, AoeEffect effect)
{
	strcopy(s_Kinds[i].func, sizeof(s_Kinds[].func), fn);
	strcopy(s_Kinds[i].model, sizeof(s_Kinds[].model), model);
	strcopy(s_Kinds[i].modelScale, sizeof(s_Kinds[].modelScale), scale);
	strcopy(s_Kinds[i].sound, sizeof(s_Kinds[].sound), sound);
	s_Kinds[i].radius = radius;
	s_Kinds[i].rate = rate;
	s_Kinds[i].duration = duration;
	s_Kinds[i].color[0] = r;
	s_Kinds[i].color[1] = g;
	s_Kinds[i].color[2] = b;
	s_Kinds[i].color[3] = a;
	s_Kinds[i].invisibleModel = invisible;
	s_Kinds[i].effect = effect;
}

static void Aoe_DefineAll()
{
	if (s_Kinds[0].func[0] != '\0')
	{
		return;
	}
	Aoe_Define(0, "Item_PandorasCamp", "models/flag/flag.mdl", "2.0", "items/powerup_pickup_supernova_activate.wav",
		300.0, 0.2, 15.0, 255, 255, 0, 255, false, AoeEffect_HealRadius);
	Aoe_Define(1, "Item_MagicCircle", "models/props_medieval/pendant_flag/pendant_flag.mdl", "1.0", "items/powerup_pickup_team_revenge.wav",
		500.0, 1.0, 15.0, 0, 255, 0, 255, false, AoeEffect_SpeedBoost);
	Aoe_Define(2, "Item_AbyssBreak", "models/props_farm/powertower01.mdl", "0.1", "items/powerup_pickup_base.wav",
		300.0, 2.0, 10.0, 0, 255, 255, 255, false, AoeEffect_RobotRadiowave);
	Aoe_Define(3, "Item_Anomaly", "models/props_gameplay/weight_scale.mdl", "1.0", "misc/halloween/merasmus_disappear.wav",
		500.0, 1.0, 12.0, 128, 128, 128, 255, false, AoeEffect_LowGravity);
	Aoe_Define(4, "Item_BeastSoul", "models/props_doomsday/power_core_type1b.mdl", "0.6", "",
		300.0, 1.0, 10.0, 255, 160, 0, 255, false, AoeEffect_Giant);
	Aoe_Define(5, "Item_EternalMidnight", "models/error.mdl", "1.0", "misc/halloween/spell_stealth.wav",
		400.0, 2.0, 20.0, 255, 255, 255, 10, true, AoeEffect_Stealth);
}

void Aoe_Precache()
{
	Aoe_DefineAll();
	for (int i = 0; i < AOE_KINDS; i++)
	{
		PrecacheModel(s_Kinds[i].model, true);
		if (s_Kinds[i].sound[0] != '\0')
		{
			PrecacheSound(s_Kinds[i].sound, true);
		}
	}
	char scream[64];
	for (int n = 7; n <= 14; n++)
	{
		Format(scream, sizeof(scream), "ambient_mp3/halloween/male_scream_%02d.mp3", n);
		PrecacheSound(scream, true);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		for (int i = 0; i < AOE_KINDS; i++)
		{
			s_hTimer[client][i] = null; // TIMER_FLAG_NO_MAPCHANGE timers died with the map
		}
	}
}

int Aoe_IndexOf(const char[] fn)
{
	Aoe_DefineAll();
	for (int i = 0; i < AOE_KINDS; i++)
	{
		if (StrEqual(s_Kinds[i].func, fn))
		{
			return i;
		}
	}
	return -1;
}

bool Aoe_IsActive(int client, const char[] fn)
{
	int i = Aoe_IndexOf(fn);
	return i != -1 && s_hTimer[client][i] != null;
}

/** Plant the field. False when it cannot be delivered (dead, entity limit, already active). */
bool Aoe_Apply(int client, const char[] fn)
{
	int i = Aoe_IndexOf(fn);
	if (i == -1 || !IsPlayerAlive(client) || s_hTimer[client][i] != null || !Cons_CanSpawnEntity(client))
	{
		return false;
	}
	float pos[3], ang[3];
	GetClientAbsOrigin(client, pos);
	ang[1] = GetRandomFloat(0.0, 360.0);

	int flag = CreateEntityByName("prop_dynamic_override");
	if (flag == -1)
	{
		return false;
	}
	DispatchKeyValueVector(flag, "origin", pos);
	DispatchKeyValueVector(flag, "angles", ang);
	DispatchKeyValue(flag, "solid", "0");
	DispatchKeyValue(flag, "model", s_Kinds[i].model);
	DispatchKeyValue(flag, "modelscale", s_Kinds[i].modelScale);
	DispatchSpawn(flag);
	if (s_Kinds[i].invisibleModel)
	{
		SetEntityRenderMode(flag, RENDER_TRANSCOLOR);
		SetEntityRenderColor(flag, 0, 0, 0, 0);
	}
	if (s_Kinds[i].effect != AoeEffect_HealRadius)
	{
		SetVariantString("OnUser1 !self:SetAnimation:ref:0.5:1");
		AcceptEntityInput(flag, "AddOutput");
		AcceptEntityInput(flag, "FireUser1");
	}
	SetEntPropEnt(flag, Prop_Send, "m_hOwnerEntity", client);
	s_iFlag[client][i] = EntIndexToEntRef(flag);

	Cons_CreateCircle(pos, s_Kinds[i].radius, s_Kinds[i].duration, 2.0, s_Kinds[i].color, false);
	DataPack ring = new DataPack();
	ring.WriteCell(GetClientUserId(client));
	ring.WriteCell(i);
	CreateTimer(0.1, Timer_AoeVerticalRing, ring, TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);

	DataPack tick = new DataPack();
	tick.WriteCell(client);
	tick.WriteCell(i);
	s_hTimer[client][i] = CreateTimer(s_Kinds[i].rate, Timer_AoeTick, tick, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);
	DataPack end = new DataPack();
	end.WriteCell(client);
	end.WriteCell(i);
	end.WriteCell(s_iFlag[client][i]);
	CreateTimer(s_Kinds[i].duration, Timer_AoeEnd, end, TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);

	char sound[96];
	if (s_Kinds[i].sound[0] != '\0')
	{
		strcopy(sound, sizeof(sound), s_Kinds[i].sound);
	}
	else
	{
		int n = GetRandomInt(7, 14);
		Format(sound, sizeof(sound), "ambient_mp3/halloween/male_scream_%02d.mp3", n <= 11 ? n : 14);
	}
	for (int k = 0; k < 5; k++)
	{
		EmitSoundToAll(sound, flag);
	}
	return true;
}

public Action Timer_AoeVerticalRing(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int i = pack.ReadCell();
	if (client != 0)
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Cons_CreateCircle(pos, s_Kinds[i].radius, s_Kinds[i].duration, 2.0, s_Kinds[i].color, true);
	}
	return Plugin_Stop;
}

public Action Timer_AoeTick(Handle timer, DataPack pack)
{
	pack.Reset();
	int owner = pack.ReadCell();
	int i = pack.ReadCell();
	int flag = EntRefToEntIndex(s_iFlag[owner][i]);
	if (flag == INVALID_ENT_REFERENCE)
	{
		s_hTimer[owner][i] = null;
		return Plugin_Stop;
	}
	float center[3], pos[3];
	GetEntPropVector(flag, Prop_Data, "m_vecAbsOrigin", center);
	bool mvm = Gamemode_IsMvM();
	for (int target = 1; target <= MaxClients; target++)
	{
		if (!Cons_IsValid(target))
		{
			continue;
		}
		GetClientAbsOrigin(target, pos);
		bool inside = GetVectorDistance(center, pos) <= s_Kinds[i].radius;
		switch (s_Kinds[i].effect)
		{
			case AoeEffect_HealRadius:
			{
				if (inside)
				{
					TF2_AddCondition(target, TFCond_RadiusHealOnDamage, s_Kinds[i].rate);
					TF2_AddCondition(target, TFCond_InHealRadius, s_Kinds[i].rate);
				}
			}
			case AoeEffect_SpeedBoost:
			{
				if (inside)
				{
					TF2_AddCondition(target, TFCond_HalloweenSpeedBoost, s_Kinds[i].rate);
				}
			}
			case AoeEffect_RobotRadiowave:
			{
				if (inside && mvm && IsFakeClient(target))
				{
					TF2_AddCondition(target, TFCond_MVMBotRadiowave, s_Kinds[i].rate);
				}
			}
			case AoeEffect_LowGravity:
			{
				SetEntityGravity(target, inside ? 0.1 : 1.0);
			}
			case AoeEffect_Giant:
			{
				if (inside)
				{
					TF2_AddCondition(target, TFCond_HalloweenGiant, s_Kinds[i].rate);
				}
			}
			case AoeEffect_Stealth:
			{
				if (inside)
				{
					TF2_AddCondition(target, TFCond_Stealthed, s_Kinds[i].rate);
				}
			}
		}
	}
	return Plugin_Continue;
}

public Action Timer_AoeEnd(Handle timer, DataPack pack)
{
	pack.Reset();
	int owner = pack.ReadCell();
	int i = pack.ReadCell();
	int ref = pack.ReadCell();
	if (s_iFlag[owner][i] == ref)
	{
		Aoe_Remove(owner, i);
	}
	return Plugin_Stop;
}

static void Aoe_Remove(int owner, int i)
{
	Titan_ClearTimer(s_hTimer[owner][i]);
	int flag = EntRefToEntIndex(s_iFlag[owner][i]);
	s_iFlag[owner][i] = INVALID_ENT_REFERENCE;
	if (flag != INVALID_ENT_REFERENCE && flag > MaxClients)
	{
		RemoveEntity(flag);
	}
	if (s_Kinds[i].effect == AoeEffect_LowGravity)
	{
		for (int target = 1; target <= MaxClients; target++)
		{
			if (Cons_IsValid(target))
			{
				SetEntityGravity(target, 1.0);
			}
		}
	}
}

void Aoe_ResetClient(int client)
{
	for (int i = 0; i < AOE_KINDS; i++)
	{
		if (s_hTimer[client][i] != null)
		{
			Aoe_Remove(client, i);
		}
	}
}

void Aoe_RemoveAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Aoe_ResetClient(client);
	}
}
