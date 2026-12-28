// titan-consumables: what keeps a Showdown (titantf/titan#274, showdown.sp) between
// its two players. Every hook is set when a fight starts and removed when it ends,
// so nothing runs here while there is no Showdown.
//
// Damage: a fighter is hurt by themselves, by the weapons of the opponent and by the
// map (falls, pits). Other players, every sentry, bosses and monsters do nothing to
// them, and a fighter does nothing to other players or to buildings. A fighter's own
// sentry goes on against everybody else; a sapper they place breaks at once.
// Healing: the health of a fighter only goes down until it is over, whoever or
// whatever heals (Medics, dispensers, health kits, lockers, regeneration). ÜberCharges,
// crit boosts and banners are taken off at once, also their own.
// Push: a blast of air of anybody but the opponent leaves the speed as it was. The
// push of a hit goes with its damage.
// Objectives: a fighter does not count on a point or a cart and cannot take a flag.

#define SHOWDOWN_TELL_SECONDS 5.0 // an outsider who shoots a fighter is told at most this often
#define SHOWDOWN_MOVED 200.0      // units from the start that count as "moved"

static int s_iGuard[2];                   // the two clients (challenger first), 0 = no fight
static int s_iGuardHealth[2];
static float s_fGuardVelocity[2][3];      // at their last think
static float s_fGuardRestore[2][3];       // what a foreign air blast is undone to
static float s_fGuardFrom[2][3];          // where they stood at the start
static float s_fGuardDealt[2];            // damage they did to the opponent
static bool s_bGuardMoved[2];
static bool s_bGuardFired[2];
static float s_fGuardTold[MAXPLAYERS + 1]; // GetGameTime() of the last line to an outsider

static const char s_sGuardBuildings[][] = { "obj_sentrygun", "obj_dispenser", "obj_teleporter" };
static const char s_sGuardObjectives[][] = { "trigger_capture_area", "item_teamflag" };
// The damage of the map itself. Everything else without a player behind it is a boss, a monster or a sentry.
static const char s_sGuardMap[][] = { "worldspawn", "trigger_", "func_", "env_", "prop_", "point_" };

void ShowGuard_Init()
{
	HookEvent("player_builtobject", ShowGuard_OnBuilt);
	HookEvent("player_sapped_object", ShowGuard_OnSapped);
	HookEvent("object_deflected", ShowGuard_OnDeflected);
}

/** 0 = the challenger, 1 = the opponent, -1 = not in a running Showdown. */
int ShowGuard_Side(int client)
{
	if (client <= 0)
	{
		return -1;
	}
	return client == s_iGuard[0] ? 0 : (client == s_iGuard[1] ? 1 : -1);
}

/** Damage this side did to the other one. */
float ShowGuard_Dealt(int side)
{
	return s_fGuardDealt[side];
}

/** This side moved and used a weapon: not somebody who just stood there. */
bool ShowGuard_Fought(int side)
{
	return s_bGuardMoved[side] && s_bGuardFired[side];
}

/** Full health with weapons and attributes; the player's own number is the class's (#3908). */
static int ShowGuard_MaxHealth(int client)
{
	int resource = GetPlayerResourceEntity();
	int most = resource > MaxClients ? GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client) : 0;
	return most > 0 ? most : GetEntProp(client, Prop_Data, "m_iMaxHealth");
}

/** Both get full health, and the hooks go on. */
void ShowGuard_Start(int challenger, int opponent)
{
	s_iGuard[0] = challenger;
	s_iGuard[1] = opponent;
	for (int side = 0; side < 2; side++)
	{
		int client = s_iGuard[side];
		s_iGuardHealth[side] = ShowGuard_MaxHealth(client);
		SetEntityHealth(client, s_iGuardHealth[side]);
		s_fGuardDealt[side] = 0.0;
		s_bGuardMoved[side] = false;
		s_bGuardFired[side] = false;
		GetClientAbsOrigin(client, s_fGuardFrom[side]);
		GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", s_fGuardVelocity[side]);
		ShowGuard_Clean(client);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		s_fGuardTold[client] = 0.0;
	}
	ShowGuard_HookAll(true);
}

/** The fight is over: every hook comes off. Safe without a fight. */
void ShowGuard_Stop()
{
	if (s_iGuard[0] == 0)
	{
		return;
	}
	ShowGuard_HookAll(false);
	s_iGuard[0] = 0;
	s_iGuard[1] = 0;
}

static void ShowGuard_HookAll(bool on)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			ShowGuard_HookDamage(client, on);
		}
	}
	for (int side = 0; side < 2; side++)
	{
		if (IsClientInGame(s_iGuard[side]))
		{
			SDKUnhook(s_iGuard[side], SDKHook_PostThinkPost, ShowGuard_OnThink);
			if (on)
			{
				SDKHook(s_iGuard[side], SDKHook_PostThinkPost, ShowGuard_OnThink);
			}
		}
	}
	for (int i = 0; i < sizeof(s_sGuardBuildings); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, s_sGuardBuildings[i])) != -1)
		{
			ShowGuard_HookDamage(entity, on);
		}
	}
	for (int i = 0; i < sizeof(s_sGuardObjectives); i++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, s_sGuardObjectives[i])) != -1)
		{
			SDKUnhook(entity, SDKHook_StartTouch, ShowGuard_OnTouch);
			SDKUnhook(entity, SDKHook_Touch, ShowGuard_OnTouch);
			if (on)
			{
				SDKHook(entity, SDKHook_StartTouch, ShowGuard_OnTouch);
				SDKHook(entity, SDKHook_Touch, ShowGuard_OnTouch);
			}
		}
	}
}

/** The damage hook of a player or a building, never twice. */
static void ShowGuard_HookDamage(int entity, bool on)
{
	SDKUnhook(entity, SDKHook_OnTakeDamage, ShowGuard_OnTakeDamage);
	if (on)
	{
		SDKHook(entity, SDKHook_OnTakeDamage, ShowGuard_OnTakeDamage);
	}
}

/** Somebody came into the game while a Showdown runs. */
void ShowGuard_OnSpawn(int client)
{
	if (s_iGuard[0] != 0)
	{
		ShowGuard_HookDamage(client, true);
	}
}

public void ShowGuard_OnBuilt(Event event, const char[] name, bool dontBroadcast)
{
	int entity = event.GetInt("index");
	if (s_iGuard[0] != 0 && entity > MaxClients && IsValidEntity(entity))
	{
		ShowGuard_HookDamage(entity, true);
	}
}

/* --------------------------------- damage --------------------------------- */

public Action ShowGuard_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	int hurt = ShowGuard_Side(victim);
	int by = ShowGuard_Side(attacker);
	if ((hurt == -1 && by == -1) || attacker == victim)
	{
		return Plugin_Continue;
	}
	bool building = ShowGuard_IsBuilding(inflictor);
	if (hurt == -1)
	{
		return building ? Plugin_Continue : Plugin_Handled; // their own sentry goes on against the others
	}
	if (by != -1)
	{
		if (building)
		{
			return Plugin_Handled;
		}
		s_fGuardDealt[by] += damage;
		return Plugin_Continue;
	}
	if (Cons_IsValid(attacker))
	{
		ShowGuard_Tell(attacker, victim);
		return Plugin_Handled;
	}
	return ShowGuard_IsMap(attacker) ? Plugin_Continue : Plugin_Handled;
}

/** A sentry's bullets come from the sentry, its rockets are their own entity. */
static bool ShowGuard_IsBuilding(int entity)
{
	char classname[32];
	return entity > MaxClients && IsValidEntity(entity) && GetEntityClassname(entity, classname, sizeof(classname))
		&& (strncmp(classname, "obj_", 4) == 0 || StrEqual(classname, "tf_projectile_sentryrocket"));
}

static bool ShowGuard_IsMap(int entity)
{
	char classname[32];
	if (entity <= 0 || !IsValidEntity(entity) || !GetEntityClassname(entity, classname, sizeof(classname)))
	{
		return true;
	}
	for (int i = 0; i < sizeof(s_sGuardMap); i++)
	{
		if (strncmp(classname, s_sGuardMap[i], strlen(s_sGuardMap[i])) == 0)
		{
			return true;
		}
	}
	return false;
}

/** Why the shots of an outsider do nothing. */
static void ShowGuard_Tell(int attacker, int victim)
{
	float now = GetGameTime();
	if (IsFakeClient(attacker) || (s_fGuardTold[attacker] != 0.0 && now - s_fGuardTold[attacker] < SHOWDOWN_TELL_SECONDS))
	{
		return;
	}
	s_fGuardTold[attacker] = now;
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(victim, name, sizeof(name));
	Titan_PrintNamed(attacker, "\x01%s\x01 is in a Showdown. Only the opponent can hurt them.", name);
}

/** A sapper of a fighter breaks at once, so the Showdown does not protect them while they sap. */
public void ShowGuard_OnSapped(Event event, const char[] name, bool dontBroadcast)
{
	int sapper = event.GetInt("sapperid");
	if (ShowGuard_Side(GetClientOfUserId(event.GetInt("userid"))) != -1 && sapper > MaxClients && IsValidEntity(sapper))
	{
		RequestFrame(ShowGuard_BreakSapper, EntIndexToEntRef(sapper));
	}
}

public void ShowGuard_BreakSapper(int ref)
{
	int sapper = EntRefToEntIndex(ref);
	if (sapper > MaxClients && IsValidEntity(sapper))
	{
		SetVariantInt(1000);
		AcceptEntityInput(sapper, "RemoveHealth");
	}
}

/* ------------------------------ healing, push ----------------------------- */

/** Runs for the two fighters only, and only while they fight. */
public void ShowGuard_OnThink(int client)
{
	int side = ShowGuard_Side(client);
	if (side == -1 || !IsPlayerAlive(client))
	{
		return;
	}
	int health = GetClientHealth(client);
	if (health > s_iGuardHealth[side])
	{
		SetEntityHealth(client, s_iGuardHealth[side]);
	}
	else
	{
		s_iGuardHealth[side] = health;
	}
	GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", s_fGuardVelocity[side]);
	if (!s_bGuardFired[side])
	{
		s_bGuardFired[side] = (GetClientButtons(client) & (IN_ATTACK | IN_ATTACK2)) != 0;
	}
	if (!s_bGuardMoved[side])
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		s_bGuardMoved[side] = GetVectorDistance(pos, s_fGuardFrom[side], true) >= SHOWDOWN_MOVED * SHOWDOWN_MOVED;
	}
}

/** ÜberCharges, resistances, crit boosts and banners: nobody gets them in a Showdown. */
static bool ShowGuard_IsBoost(TFCond condition)
{
	switch (condition)
	{
		case TFCond_Ubercharged, TFCond_UberchargeFading, TFCond_UberchargedHidden, TFCond_UberchargedCanteen,
			TFCond_UberchargedOnTakeDamage, TFCond_Kritzkrieged, TFCond_HalloweenCritCandy, TFCond_CritCanteen,
			TFCond_Buffed, TFCond_DefenseBuffed, TFCond_DefenseBuffNoCritBlock, TFCond_RegenBuffed, TFCond_MegaHeal,
			TFCond_UberBulletResist, TFCond_UberBlastResist, TFCond_UberFireResist,
			TFCond_SmallBulletResist, TFCond_SmallBlastResist, TFCond_SmallFireResist,
			TFCond_BulletImmune, TFCond_BlastImmune, TFCond_FireImmune:
		{
			return true;
		}
	}
	return false;
}

/** What a thrown jar leaves, and the class that can throw it: without that opponent it came from outside. */
static bool ShowGuard_IsForeign(TFCond condition, int opponent)
{
	switch (condition)
	{
		case TFCond_Jarated:
		{
			return TF2_GetPlayerClass(opponent) != TFClass_Sniper;
		}
		case TFCond_Milked:
		{
			return TF2_GetPlayerClass(opponent) != TFClass_Scout;
		}
		case TFCond_Gas:
		{
			return TF2_GetPlayerClass(opponent) != TFClass_Pyro;
		}
	}
	return false;
}

void ShowGuard_OnCondition(int client, TFCond condition)
{
	int side = ShowGuard_Side(client);
	if (side != -1 && (ShowGuard_IsBoost(condition) || ShowGuard_IsForeign(condition, s_iGuard[1 - side])))
	{
		TF2_RemoveCondition(client, condition);
	}
}

/** The start: nothing from before the Showdown helps or hurts them. */
static void ShowGuard_Clean(int client)
{
	for (int i = 0; i <= view_as<int>(TFCond_FireImmune); i++)
	{
		TFCond condition = view_as<TFCond>(i);
		if (ShowGuard_IsBoost(condition) && TF2_IsPlayerInCondition(client, condition))
		{
			TF2_RemoveCondition(client, condition);
		}
	}
	static const TFCond harm[] = { TFCond_OnFire, TFCond_Bleeding, TFCond_Jarated, TFCond_Milked, TFCond_Gas };
	for (int i = 0; i < sizeof(harm); i++)
	{
		if (TF2_IsPlayerInCondition(client, harm[i]))
		{
			TF2_RemoveCondition(client, harm[i]);
		}
	}
}

/** A Pyro blew a player away (object_entindex is the player then): undone for a fighter unless it was the opponent. */
public void ShowGuard_OnDeflected(Event event, const char[] name, bool dontBroadcast)
{
	int side = ShowGuard_Side(event.GetInt("object_entindex"));
	if (side == -1 || ShowGuard_Side(GetClientOfUserId(event.GetInt("userid"))) == 1 - side)
	{
		return;
	}
	for (int i = 0; i < 3; i++)
	{
		s_fGuardRestore[side][i] = s_fGuardVelocity[side][i];
	}
	RequestFrame(ShowGuard_RestoreVelocity, GetClientUserId(s_iGuard[side]));
}

public void ShowGuard_RestoreVelocity(int userid)
{
	int client = GetClientOfUserId(userid);
	int side = ShowGuard_Side(client);
	if (side != -1 && IsPlayerAlive(client))
	{
		TeleportEntity(client, NULL_VECTOR, NULL_VECTOR, s_fGuardRestore[side]);
	}
}

/* ------------------------------- objectives ------------------------------- */

public Action ShowGuard_OnTouch(int entity, int other)
{
	return ShowGuard_Side(other) != -1 ? Plugin_Handled : Plugin_Continue;
}

/** The player holds the intelligence, or stands in the box of a capture point or a cart. */
bool ShowGuard_OnObjective(int client)
{
	if (HasEntProp(client, Prop_Send, "m_hItem") && GetEntPropEnt(client, Prop_Send, "m_hItem") != -1)
	{
		return true;
	}
	float pos[3], origin[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, pos);
	int area = -1;
	while ((area = FindEntityByClassname(area, s_sGuardObjectives[0])) != -1)
	{
		if (!HasEntProp(area, Prop_Send, "m_vecMins"))
		{
			continue;
		}
		GetEntPropVector(area, Prop_Data, "m_vecAbsOrigin", origin);
		GetEntPropVector(area, Prop_Send, "m_vecMins", mins);
		GetEntPropVector(area, Prop_Send, "m_vecMaxs", maxs);
		bool inside = true;
		for (int i = 0; i < 3 && inside; i++)
		{
			// a player is 24 units to each side of the origin and 83 high
			inside = pos[i] >= origin[i] + mins[i] - (i == 2 ? 83.0 : 24.0) && pos[i] <= origin[i] + maxs[i] + (i == 2 ? 0.0 : 24.0);
		}
		if (inside)
		{
			return true;
		}
	}
	return false;
}
