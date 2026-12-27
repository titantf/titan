// titan-consumables: area consumables (legacy consumable/{pandorascamp,
// magiccircle,abyssbreak,anomaly,beastsoul,eternalmidnight}.sp). The six
// legacy files were copies of one template; they are one data table here.
// A flag prop is planted at the player's feet with a ground ring and a
// vertical ring; every `rate` seconds players inside `radius` get the
// effect. Each field lasts `duration` seconds (60 s for all six, #896).
// One active field per kind and player.
//
// Beast Soul (#1296) used to hand HalloweenGiant to everyone inside for one
// tick at a time. TF2 sets health to the giant max when the form goes on and
// to the normal max when it comes off, so the gap between ticks snapped
// players back to normal size, and robots, Legends and bosses that walked in
// were cut to class health for good. Now the form only goes to human players
// of the owner's team at normal size and class health; it is held for the
// whole stay (each tick extends it past the next one), taken off on exit and
// at expiry, and health never ends lower than it was before the form. The
// other five kinds only add conditions or gravity and never touch health.

enum AoeEffect
{
	AoeEffect_HealRadius = 0,   // RadiusHealOnDamage + InHealRadius
	AoeEffect_SpeedBoost,       // HalloweenSpeedBoost
	AoeEffect_RobotRadiowave,   // MVMBotRadiowave on bots (MvM only)
	AoeEffect_LowGravity,       // gravity 0.1 inside any of them, 1.0 again on the way out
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
// A beam's life is networked as at most 25.6 s, so fields that last longer
// draw their rings for this long and redraw them until the field ends.
#define AOE_RING_LIFE 20.0

// Beast Soul: each tick holds the form this much past the next tick.
#define AOE_GIANT_HOLD 2.0

static AoeKind s_Kinds[AOE_KINDS];
static Handle s_hTimer[MAXPLAYERS + 1][AOE_KINDS];
static int s_iFlag[MAXPLAYERS + 1][AOE_KINDS];
/** Beast Soul: whose field made this player giant (0 = none), and the health before it. */
static int s_iGiantOwner[MAXPLAYERS + 1];
static int s_iGiantHealth[MAXPLAYERS + 1];
static bool s_bAoeLow[MAXPLAYERS + 1]; // an Anomaly holds this player's gravity low
/** TF2 class health by TFClassType (scout, sniper, soldier, demo, medic, heavy, pyro, spy, engineer). */
static const int s_iClassHealth[10] = { 0, 125, 125, 200, 175, 150, 300, 175, 125, 125 };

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
		300.0, 0.2, 60.0, 255, 255, 0, 255, false, AoeEffect_HealRadius);
	Aoe_Define(1, "Item_MagicCircle", "models/props_medieval/pendant_flag/pendant_flag.mdl", "1.0", "items/powerup_pickup_team_revenge.wav",
		500.0, 1.0, 60.0, 0, 255, 0, 255, false, AoeEffect_SpeedBoost);
	Aoe_Define(2, "Item_AbyssBreak", "models/props_farm/powertower01.mdl", "0.1", "items/powerup_pickup_base.wav",
		300.0, 2.0, 60.0, 0, 255, 255, 255, false, AoeEffect_RobotRadiowave);
	Aoe_Define(3, "Item_Anomaly", "models/props_gameplay/weight_scale.mdl", "1.0", "misc/halloween/merasmus_disappear.wav",
		500.0, 1.0, 60.0, 128, 128, 128, 255, false, AoeEffect_LowGravity);
	Aoe_Define(4, "Item_BeastSoul", "models/props_doomsday/power_core_type1b.mdl", "0.6", "",
		300.0, 1.0, 60.0, 255, 160, 0, 255, false, AoeEffect_Giant);
	Aoe_Define(5, "Item_EternalMidnight", "models/error.mdl", "1.0", "misc/halloween/spell_stealth.wav",
		400.0, 2.0, 60.0, 255, 255, 255, 10, true, AoeEffect_Stealth);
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
		s_iGiantOwner[client] = 0;
	}
}

/**
 * Beast Soul only grows the owner's own team: living human players at normal
 * size with no more than twice their class health. Robots and Legends (bots),
 * bosses and anyone already resized keep their own form and health.
 */
static bool Aoe_CanGiant(int owner, int target)
{
	if (!IsClientInGame(owner) || !IsPlayerAlive(target) || IsFakeClient(target) || GetClientTeam(target) != GetClientTeam(owner))
	{
		return false;
	}
	if (TF2_IsPlayerInCondition(target, TFCond_HalloweenGiant) || GetEntPropFloat(target, Prop_Send, "m_flModelScale") != 1.0)
	{
		return false;
	}
	int cls = view_as<int>(TF2_GetPlayerClass(target));
	if (cls < 1 || cls > 9)
	{
		return false;
	}
	return GetEntProp(target, Prop_Data, "m_iMaxHealth") <= s_iClassHealth[cls] * 2;
}

static void Aoe_GiantOn(int owner, int target, float hold)
{
	int before = GetClientHealth(target);
	s_iGiantOwner[target] = owner;
	s_iGiantHealth[target] = before;
	TF2_AddCondition(target, TFCond_HalloweenGiant, hold);
	if (GetClientHealth(target) < before)
	{
		SetEntityHealth(target, before);
	}
}

/** Takes the form off; health ends no lower than before the form, or than the giant had left. */
static void Aoe_GiantOff(int target)
{
	s_iGiantOwner[target] = 0;
	if (!IsClientInGame(target) || !IsPlayerAlive(target) || !TF2_IsPlayerInCondition(target, TFCond_HalloweenGiant))
	{
		return;
	}
	int now = GetClientHealth(target);
	int keep = now < s_iGiantHealth[target] ? now : s_iGiantHealth[target];
	TF2_RemoveCondition(target, TFCond_HalloweenGiant);
	if (GetClientHealth(target) < keep)
	{
		SetEntityHealth(target, keep);
	}
}

/** Ends the form on everyone this owner's Beast Soul made giant. */
static void Aoe_GiantOffAll(int owner)
{
	for (int target = 1; target <= MaxClients; target++)
	{
		if (s_iGiantOwner[target] == owner)
		{
			Aoe_GiantOff(target);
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

	Cons_CreateCircle(pos, s_Kinds[i].radius, Aoe_RingLife(s_Kinds[i].duration), 2.0, s_Kinds[i].color, false);
	if (s_Kinds[i].duration > AOE_RING_LIFE)
	{
		DataPack redraw = new DataPack();
		redraw.WriteCell(i);
		redraw.WriteCell(s_iFlag[client][i]);
		redraw.WriteFloat(GetGameTime() + s_Kinds[i].duration);
		CreateTimer(AOE_RING_LIFE, Timer_AoeRedrawRings, redraw, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);
	}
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
		Cons_CreateCircle(pos, s_Kinds[i].radius, Aoe_RingLife(s_Kinds[i].duration), 2.0, s_Kinds[i].color, true);
	}
	return Plugin_Stop;
}

static float Aoe_RingLife(float remaining)
{
	return remaining < AOE_RING_LIFE ? remaining : AOE_RING_LIFE;
}

public Action Timer_AoeRedrawRings(Handle timer, DataPack pack)
{
	pack.Reset();
	int i = pack.ReadCell();
	int flag = EntRefToEntIndex(pack.ReadCell());
	float remaining = pack.ReadFloat() - GetGameTime();
	if (flag == INVALID_ENT_REFERENCE || remaining < 0.5)
	{
		return Plugin_Stop;
	}
	float pos[3];
	GetEntPropVector(flag, Prop_Data, "m_vecAbsOrigin", pos);
	float life = Aoe_RingLife(remaining);
	Cons_CreateCircle(pos, s_Kinds[i].radius, life, 2.0, s_Kinds[i].color, false);
	Cons_CreateCircle(pos, s_Kinds[i].radius, life, 2.0, s_Kinds[i].color, true);
	return remaining > AOE_RING_LIFE ? Plugin_Continue : Plugin_Stop;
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
		Aoe_Remove(owner, i); // a round restart took the flag: nobody stays a giant or light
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
		bool inside = GetVectorDistance(center, pos) <= s_Kinds[i].radius && !Slender_IsGhost(target);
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
				Aoe_Gravity(target, i);
			}
			case AoeEffect_Giant:
			{
				if (s_iGiantOwner[target] == owner)
				{
					if (!IsPlayerAlive(target) || !TF2_IsPlayerInCondition(target, TFCond_HalloweenGiant))
					{
						s_iGiantOwner[target] = 0; // died, or something else ended the form
					}
					else if (inside)
					{
						TF2_AddCondition(target, TFCond_HalloweenGiant, s_Kinds[i].rate + AOE_GIANT_HOLD);
					}
					else
					{
						Aoe_GiantOff(target);
					}
				}
				else if (inside && s_iGiantOwner[target] == 0 && Aoe_CanGiant(owner, target))
				{
					Aoe_GiantOn(owner, target, s_Kinds[i].rate + AOE_GIANT_HOLD);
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

/** Anomaly: low in anyone's field, normal once out of all of them. Other gravity (Moon Boots, RTD, a Slender ghost) is left alone. */
static void Aoe_Gravity(int target, int kind)
{
	float pos[3], center[3];
	GetClientAbsOrigin(target, pos);
	bool inside, ghost = Slender_IsGhost(target);
	for (int owner = 1; owner <= MaxClients && !inside && !ghost; owner++)
	{
		int flag = EntRefToEntIndex(s_iFlag[owner][kind]);
		if (flag > MaxClients)
		{
			GetEntPropVector(flag, Prop_Data, "m_vecAbsOrigin", center);
			inside = GetVectorDistance(center, pos) <= s_Kinds[kind].radius;
		}
	}
	if (inside)
	{
		SetEntityGravity(target, 0.1);
	}
	else if (s_bAoeLow[target] && !ghost && GetEntityGravity(target) < 0.15)
	{
		SetEntityGravity(target, 1.0);
	}
	s_bAoeLow[target] = inside;
}

/** The gravity an Anomaly holds this player at, 0.0 for none. */
float Aoe_HeldGravity(int client)
{
	return s_bAoeLow[client] ? 0.1 : 0.0;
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
	if (s_Kinds[i].effect == AoeEffect_Giant)
	{
		Aoe_GiantOffAll(owner);
	}
	if (s_Kinds[i].effect == AoeEffect_LowGravity)
	{
		for (int target = 1; target <= MaxClients; target++)
		{
			if (Cons_IsValid(target))
			{
				Aoe_Gravity(target, i);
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
	s_iGiantOwner[client] = 0;
	s_bAoeLow[client] = false;
}

void Aoe_RemoveAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Aoe_ResetClient(client);
	}
}
