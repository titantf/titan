// titan-consumables: the body of a Royal Titan and a Mega Hulk (titantf/titan#286).
// giant.sp owns who is one, the size, the time and every clean-up, and calls
// Colossus_On and Colossus_Off for what these two have on top of a size:
//   health  TF2 is told the max health each time it asks (SDKHook_GetMaxHealth),
//           never a stat on the player, so nothing can stay behind
//   no heal the health only goes down, whatever heals the player
//   power   move speed, fire rate (melee too), reload and damage (#1906): TF2's
//           own attributes on the player, on top of those of the weapon in hand
//           (none on a server without tf2attributes)
//   colour  the body, hats and skin (colossus_look.sp)

#define COLOSSUS_CHECK 0.5 // seconds between two looks at what a resupply or another plugin took away

static char s_sColossusPower[COLOSSUS_POWERS][] = { "move speed penalty", "fire rate bonus", "Reload time decreased", "damage bonus" };
static float s_flColossusPower[MAXPLAYERS + 1][COLOSSUS_POWERS];
static float s_flColossusNext[MAXPLAYERS + 1]; // GetGameTime() of the next look
static int s_iColossusMax[MAXPLAYERS + 1];    // the max health while it is on (0 = off)
static int s_iColossusOwn[MAXPLAYERS + 1];    // the player's own max health, as TF2 last worked it out
static int s_iColossusHealth[MAXPLAYERS + 1]; // the lowest health so far

/** The player's max health now, as TF2 and other plugins made it. */
int Colossus_OwnMax(int client)
{
	int own = GetEntProp(client, Prop_Data, "m_iMaxHealth");
	int resource = GetPlayerResourceEntity();
	if (resource > 0 && IsValidEntity(resource))
	{
		int shown = GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
		if (shown > own)
		{
			own = shown;
		}
	}
	return own;
}

/** The player is a Royal Titan or a Mega Hulk now. */
bool Colossus_Is(int client)
{
	return s_iColossusMax[client] > 0;
}

void Colossus_On(int client, int health, const float power[COLOSSUS_POWERS], const int color[3], bool glow)
{
	s_iColossusOwn[client] = Colossus_OwnMax(client);
	s_iColossusMax[client] = health;
	s_iColossusHealth[client] = health;
	s_flColossusPower[client] = power;
	s_flColossusNext[client] = GetGameTime() + COLOSSUS_CHECK;
	SDKHook(client, SDKHook_GetMaxHealth, Colossus_OnGetMaxHealth);
	SDKHook(client, SDKHook_PostThinkPost, Colossus_OnPostThink);
	SDKHook(client, SDKHook_OnTakeDamageAlivePost, Colossus_OnHurt);
	SetEntityHealth(client, health);
	Colossus_Power(client);
	ColossusLook_On(client, color, glow);
}

/** Gives the player each attribute of their kind that is not on them. */
static void Colossus_Power(int client)
{
	bool changed = false;
	for (int i = 0; g_bAttrib && i < COLOSSUS_POWERS; i++)
	{
		if (s_flColossusPower[client][i] != 1.0 && TF2Attrib_GetByName(client, s_sColossusPower[i]) == Address_Null)
		{
			TF2Attrib_SetByName(client, s_sColossusPower[i], s_flColossusPower[client][i]);
			changed = true;
		}
	}
	if (changed)
	{
		Colossus_NewSpeed(client);
	}
}

/** The player's own body again; also for one who just died or respawned. Must be in game. */
void Colossus_Off(int client)
{
	if (s_iColossusMax[client] == 0)
	{
		return;
	}
	int own = s_iColossusOwn[client];
	Colossus_Forget(client);
	SDKUnhook(client, SDKHook_GetMaxHealth, Colossus_OnGetMaxHealth);
	SDKUnhook(client, SDKHook_PostThinkPost, Colossus_OnPostThink);
	SDKUnhook(client, SDKHook_OnTakeDamageAlivePost, Colossus_OnHurt);
	if (own > 0 && GetClientHealth(client) > own)
	{
		SetEntityHealth(client, own);
	}
	for (int i = 0; g_bAttrib && i < COLOSSUS_POWERS; i++)
	{
		if (s_flColossusPower[client][i] != 1.0)
		{
			TF2Attrib_RemoveByName(client, s_sColossusPower[i]);
		}
	}
	if (g_bAttrib)
	{
		Colossus_NewSpeed(client);
	}
	ColossusLook_Off(client);
}

/** Only the state: the player left or the map ended, and the hooks went with them. */
void Colossus_Forget(int client)
{
	s_iColossusMax[client] = 0;
	s_iColossusOwn[client] = 0;
	s_iColossusHealth[client] = 0;
	ColossusLook_Drop(client);
}

/**
 * A weapon that was fired before remembers its speed and damage, and clearing the player's memory leaves the weapon's
 * alone, so each weapon is cleared too. TF2 works out the move speed again when a speed condition ends.
 */
static void Colossus_NewSpeed(int client)
{
	TF2Attrib_ClearCache(client);
	for (int i = 0; i < GetEntPropArraySize(client, Prop_Send, "m_hMyWeapons"); i++)
	{
		int weapon = GetEntPropEnt(client, Prop_Send, "m_hMyWeapons", i);
		if (weapon != -1)
		{
			TF2Attrib_ClearCache(weapon);
		}
	}
	if (IsPlayerAlive(client))
	{
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, 0.01);
	}
}

public Action Colossus_OnGetMaxHealth(int client, int &maxhealth)
{
	s_iColossusOwn[client] = maxhealth;
	if (s_iColossusMax[client] <= maxhealth)
	{
		return Plugin_Continue;
	}
	maxhealth = s_iColossusMax[client];
	return Plugin_Changed;
}

/** A hit counts at once, also one of a plugin (those pass OnTakeDamage by): a health kit under the player heals before their next PostThink. */
public void Colossus_OnHurt(int victim, int attacker, int inflictor, float damage, int damagetype)
{
	int health = GetClientHealth(victim);
	if (health < s_iColossusHealth[victim])
	{
		s_iColossusHealth[victim] = health;
	}
}

/** What was taken away comes back, and no healing: health above the lowest so far (a Medic, a health kit, a resupply locker) goes again. */
public void Colossus_OnPostThink(int client)
{
	if (s_iColossusMax[client] == 0 || !IsPlayerAlive(client))
	{
		return;
	}
	bool check = GetGameTime() >= s_flColossusNext[client];
	if (check)
	{
		s_flColossusNext[client] = GetGameTime() + COLOSSUS_CHECK;
		Colossus_Power(client);
	}
	ColossusLook_Think(client, check);
	int health = GetClientHealth(client);
	if (health > s_iColossusHealth[client])
	{
		SetEntityHealth(client, s_iColossusHealth[client]);
	}
	else
	{
		s_iColossusHealth[client] = health;
	}
}
