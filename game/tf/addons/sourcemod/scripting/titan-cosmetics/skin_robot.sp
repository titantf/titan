// titan-cosmetics: the gold weapon of an Australium robot (titantf/titan#1763).
// titan-mvm says which robot is one (titan/gold-weapon) and says so every second.
//
// First TF2's own way, on the robot's real weapon: the item style of its gold
// look. No entity, and a barrel that turns is gold too. TF2's plain weapons have
// no such style, but their "Upgradeable" twins do: same class, model, stats and
// kill icon, only another item number (titan/gold-items). So a robot's plain weapon has its twin's
// number while the robot lives. Only robots: a player's weapon keeps its number.
//
// Every other weapon gets the copy of the Golden skin (skin_weapons.sp): one
// entity, and none when the server is near its limit. The weapon under it has the
// gold tint, as a player's has: the copy in a war paint is see-through (skin_paint.sp).
//
// The real weapon is itself again before the robot dies, so what it drops is no
// gold weapon and has its own number and stats.

#include <titan/gold-weapon>

/** How long a robot may be without gold before the log says so: its weapon comes a moment after the spawn. */
#define SKIN_ROBOT_LOG_SECONDS 3.0

static bool s_bRobot[MAXPLAYERS + 1];
/** The real weapon that is gold now, 0 for none, and its own item number. */
static int s_iReal[MAXPLAYERS + 1];
static int s_iRealItem[MAXPLAYERS + 1];
/** The weapon in the gold tint, 0 for none. */
static int s_iTinted[MAXPLAYERS + 1];
/** One log line per life. */
static bool s_bLogged[MAXPLAYERS + 1];
static float s_fSince[MAXPLAYERS + 1];

public any Native_GoldRobot(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return 0;
	}
	if (!GetNativeCell(2))
	{
		SkinRobot_Off(client);
	}
	else if (!s_bRobot[client] && IsPlayerAlive(client))
	{
		s_bRobot[client] = true;
		s_fSince[client] = GetGameTime();
		SDKHook(client, SDKHook_OnTakeDamageAlive, SkinRobot_OnHurt);
		SkinRobot_Look(client);
	}
	return 0;
}

bool SkinRobot_On(int client)
{
	return s_bRobot[client];
}

/** The robot is gone, hides or died: its weapon is as it was. */
void SkinRobot_Off(int client)
{
	if (!s_bRobot[client])
	{
		return;
	}
	s_bRobot[client] = false;
	SDKUnhook(client, SDKHook_OnTakeDamageAlive, SkinRobot_OnHurt);
	SkinRobot_Restore(client);
	SkinCopy_RemoveFor(client, SKIN_END_SWITCH);
}

/** The next life has a log line of its own. */
void SkinRobot_OnDeath(int client)
{
	SkinRobot_Off(client);
	s_bLogged[client] = false;
}

void SkinRobot_Reset(int client)
{
	s_bRobot[client] = false;
	s_iReal[client] = 0;
	s_iTinted[client] = 0;
	s_bLogged[client] = false;
}

/** The weapons go with the map. */
void SkinRobot_OnMapEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			SkinRobot_Off(client);
		}
		SkinRobot_Reset(client);
	}
}

void SkinRobot_OnPluginEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			SkinRobot_Off(client);
		}
	}
}

/** The weapon in the robot's hands is gold: at once after a switch, and looked at a few times a second. */
void SkinRobot_Look(int client)
{
	if (!IsPlayerAlive(client))
	{
		return;
	}
	int weapon = SkinWeapons_Active(client);
	if (s_iReal[client] != 0 && EntRefToEntIndex(s_iReal[client]) != weapon)
	{
		SkinRobot_Restore(client);
	}
	if (weapon != -1)
	{
		SkinRobot_Real(client, weapon);
	}
	SkinRobot_Tint(client, weapon);
	SkinWeapons_Cover(client);
	SkinRobot_Log(client, weapon);
}

/** The real weapon in TF2's own gold, when its model and item have one. */
static void SkinRobot_Real(int client, int weapon)
{
	if (SkinRobot_IsReal(client, weapon) || !SkinStock_On() || SkinStock_Item(weapon, SkinWeapons_Model(weapon)) == 0
		|| TF2Attrib_GetByDefIndex(weapon, SKIN_ATTRIB_STYLE) != Address_Null)
	{
		return;
	}
	int item = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	int gold = Titan_GoldItem(item);
	if (gold == 0)
	{
		return;
	}
	s_iReal[client] = EntIndexToEntRef(weapon);
	s_iRealItem[client] = item;
	if (gold != item)
	{
		SetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex", gold);
	}
	TF2Attrib_SetByDefIndex(weapon, SKIN_ATTRIB_STYLE, SKIN_STOCK_STYLE);
}

/** The weapon in the robot's hands in the gold tint, unless it is gold itself; the one before is itself again. */
static void SkinRobot_Tint(int client, int weapon)
{
	bool tint = weapon != -1 && !SkinRobot_IsReal(client, weapon) && !SkinWeapons_IsOwnGold(weapon);
	int ref = tint ? EntIndexToEntRef(weapon) : 0;
	if (ref == s_iTinted[client])
	{
		return;
	}
	SkinRobot_Untint(client);
	if (tint)
	{
		SkinCopy_Tint(weapon, STATUE_GOLD);
		s_iTinted[client] = ref;
	}
}

static void SkinRobot_Untint(int client)
{
	int weapon = s_iTinted[client] != 0 ? EntRefToEntIndex(s_iTinted[client]) : -1;
	s_iTinted[client] = 0;
	if (weapon > MaxClients && IsValidEntity(weapon))
	{
		SetEntityRenderColor(weapon, 255, 255, 255, 255);
	}
}

/** `weapon` itself is gold on this robot, so it needs no copy. */
bool SkinRobot_IsReal(int client, int weapon)
{
	return s_iReal[client] != 0 && EntRefToEntIndex(s_iReal[client]) == weapon;
}

static void SkinRobot_Restore(int client)
{
	SkinRobot_Untint(client);
	int weapon = s_iReal[client] != 0 ? EntRefToEntIndex(s_iReal[client]) : -1;
	s_iReal[client] = 0;
	if (weapon <= MaxClients || !IsValidEntity(weapon))
	{
		return;
	}
	SetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex", s_iRealItem[client]);
	if (g_bAttrib)
	{
		TF2Attrib_RemoveByDefIndex(weapon, SKIN_ATTRIB_STYLE);
	}
}

/** A hit that kills: the weapon is itself again before the game drops it. A robot that lives gets the gold back at the next look. */
public Action SkinRobot_OnHurt(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	if (damage >= float(GetClientHealth(victim)))
	{
		SkinRobot_Restore(victim);
	}
	return Plugin_Continue;
}

/** One line per robot: what it holds, and whether and how that is gold. */
static void SkinRobot_Log(int client, int weapon)
{
	if (s_bLogged[client])
	{
		return;
	}
	bool late = GetGameTime() - s_fSince[client] >= SKIN_ROBOT_LOG_SECONDS;
	if (weapon == -1 && !late)
	{
		return;
	}
	char how[96];
	bool gold = weapon != -1 && SkinRobot_IsGold(client, weapon, how, sizeof(how));
	if (!gold && !late)
	{
		return;
	}
	s_bLogged[client] = true;
	static const char classes[][] = { "robot", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };
	char name[64] = "no weapon";
	int item = -1;
	if (weapon != -1)
	{
		GetEntityClassname(weapon, name, sizeof(name));
		item = SkinRobot_IsReal(client, weapon) ? s_iRealItem[client] : GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	}
	LogMessage("Australium robot: %s%s holds %s (item %d), gold %s%s%s", Titan_IsGiant(client) ? "giant " : "",
		classes[view_as<int>(TF2_GetPlayerClass(client))], name, item, gold ? "yes" : "NO", how[0] != '\0' ? ": " : "", how);
}

/** Read back from the weapon or its copy. `how` says which way, or why not. */
static bool SkinRobot_IsGold(int client, int weapon, char[] how, int size)
{
	if (SkinRobot_IsReal(client, weapon))
	{
		Address style = TF2Attrib_GetByDefIndex(weapon, SKIN_ATTRIB_STYLE);
		int item = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
		FormatEx(how, size, "TF2's own on the weapon itself, shown as item %d, no entity", item);
		return style != Address_Null && TF2Attrib_GetValue(style) == SKIN_STOCK_STYLE && item == Titan_GoldItem(s_iRealItem[client]);
	}
	return SkinWeapons_HasGold(client, weapon, how, size);
}
