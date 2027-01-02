// tf2x10: a weapon that a plugin made and put in a player's hands (titantf/titan#7056), such as one of a loadout from
// titan.tf. TF2Items tells only of what TF2 itself gives, so the plugin asks for the stats: TitanX10_StatsWeapon. They are
// the ones the player's own weapon of that kind gets.

#define GIVEN_SPAWN 0.5 // seconds after TF2 gave the player their items in which a weapon is still part of them

static float givenAt[MAXPLAYERS + 1]; // when TF2 gave them their items
static bool givenTimer[MAXPLAYERS + 1];
static ArrayList givenLogged; // items the log named on this map
static char givenMap[PLATFORM_MAX_PATH];

/** TF2 gave the player their items: a spawn or a locker. */
void Given_OnItems(int client)
{
	givenAt[client] = GetGameTime();
}

// native bool TitanX10_StatsWeapon(int client, int weapon);
public any Native_StatsWeapon(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	int weapon = EntRefToEntIndex(GetNativeCell(2));
	if (!cvarEnabled.BoolValue || client < 1 || client > MaxClients || !IsClientInGame(client)
		 || (!cvarIncludeBots.BoolValue && IsFakeClient(client)) || ShouldDisableWeapons(client)
		 || weapon <= MaxClients || !IsValidEntity(weapon) || !HasEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex")
		 || GetEntPropEnt(weapon, Prop_Send, "m_hOwnerEntity") != client)
	{
		return false;
	}
	char classname[64];
	GetEntityClassname(weapon, classname, sizeof(classname));
	int item = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	if (!isCompatibleItem(classname, item) || !PutStats(client, classname, item, weapon))
	{
		return false;
	}
	Given_Update(client, item);
	Given_Log(weapon, classname, item);
	return true;
}

/** One line for each item on a map. */
static void Given_Log(int weapon, const char[] classname, int item)
{
	char map[PLATFORM_MAX_PATH], stat[32] = "damage bonus";
	GetCurrentMap(map, sizeof(map));
	if (givenLogged == null || !StrEqual(map, givenMap))
	{
		delete givenLogged;
		givenLogged = new ArrayList();
		givenMap = map;
	}
	if (givenLogged.FindValue(item) != -1)
	{
		return;
	}
	givenLogged.Push(item);
	Address damage = TF2Attrib_GetByName(weapon, stat);
	LogMessage("x10 stats: %s item %d, map %s, %s list, damage bonus %.2f", classname, item, map, selectedMod,
		damage == Address_Null ? 1.0 : TF2Attrib_GetValue(damage));
}

/** What tf2x10 remembers of the player's weapons. With their items at a spawn: as OnPostInventoryApplication, once for all of them. */
static void Given_Update(int client, int item)
{
	if (GetGameTime() - givenAt[client] < GIVEN_SPAWN)
	{
		if (!givenTimer[client])
		{
			givenTimer[client] = true;
			CreateTimer(0.1, Given_Timer, client | (GetClientUserId(client) << 8));
		}
		return;
	}
	// In the middle of a life: what UpdateVariables starts over is of the player's other weapons
	int cabersLeft = cabers[client];
	int dalokohsHealth = dalokohs[client];
	UpdateVariables(client);
	dalokohs[client] = dalokohsHealth;
	if (hasCaber[client] && item != 307)
	{
		cabers[client] = cabersLeft;
	}
	TF2_AddCondition(client, TFCond_SpeedBuffAlly, 0.01); //recalc speed
}

public Action Given_Timer(Handle timer, any data)
{
	givenTimer[data & 0xFF] = false;
	return Timer_FixClips(timer, data >> 8);
}
