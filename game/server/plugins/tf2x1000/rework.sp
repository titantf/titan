// tf2x1000: weapon changes that no stat of TF2 can make (titantf/Weapon-Multipliers#4, from the players' suggestions).
//
//   Bleed        ten times TF2's 4 damage per tick: Boston Basher, Three-Rune Blade, Southern Hospitality, Tribalman's
//                Shiv, Flying Guillotine and Wrap Assassin. Your own bleed after a miss stays as in TF2.
//   Bleed time   TF2 holds the first tick back until the map is as old as the bleed is long, so 5,000 seconds in the
//                list gave no bleed for 83 minutes. Every weapon with a bleed in the list now bleeds at once.
//   Swords       each head of an Eyelander, Headtaker or Nessie's Nine Iron adds health, up to four times the listed
//                health. Not with the Ali Baba's Wee Booties or the Bootlegger.
//   Stomps       those of the Thermal Thruster do ten times the damage too, as with the Mantreads.
//   Darwin's Danger Shield  a fire stat under 0 heals: -4 is four times the damage.
//   Flare guns   a flare that blows up on its own Pyro overheals them and still throws them. The Flare Gun and the
//                Manmelter have no explosion.
//   Amputator    the taunt heals 2,500 a second on top of TF2's 25.
//   Not with the MvM list, where both weapons are balanced against robots:
//   Crit-a-Cola  1.5 times the damage on top of the mini-crits.
//   Phlogistinator  Mmmph needs three times the damage.
//
// The maths are in rework-pure.sp.

#define REWORK_BLEED        10.0
#define REWORK_STOMP        10.0
#define REWORK_COLA         1.5
#define REWORK_TAUNT_HEAL   2500
#define REWORK_TAUNT_RANGE  450.0    // TF2's own
#define REWORK_FLARE_SAFE   1000000  // more than any flare does to its Pyro
#define REWORK_BLEED_TIME   "bleeding duration"
#define REWORK_HEALTH       "max health additive bonus"
// On the player. TF2 adds it up like the bonus, which tf2x1000_basehealth has (titan's copy).
#define REWORK_HEADS        "max health additive penalty"

static float reworkHeads[MAXPLAYERS + 1]; // health of the heads that the player carries now
static float reworkNext[MAXPLAYERS + 1];  // when the heads are counted again
static int reworkFlare[MAXPLAYERS + 1];   // health before the player's own flare, 0: none
static int reworkBleeder = -1;            // reference of the weapon with a shorter bleed during this hit, -1: none
static float reworkBleed;                 // its listed bleed time
static float reworkRage;                  // Mmmph of the attacker before the hit, -1: not a Phlogistinator

static bool Rework_Plays(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client)
		&& (cvarIncludeBots.BoolValue || IsValidClient(client)) && !ShouldDisableWeapons(client);
}

static bool Rework_Mvm()
{
	return StrEqual(selectedMod, "mvm");
}

static int Rework_Item(int entity)
{
	return entity > MaxClients && IsValidEntity(entity) && HasEntProp(entity, Prop_Send, "m_iItemDefinitionIndex")
		? GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex") : -1;
}

static int Rework_MostHealth(int client)
{
	return GetEntProp(GetPlayerResourceEntity(), Prop_Send, "m_iMaxHealth", _, client);
}

static void Rework_SetHealth(int client, int health)
{
	SetEntProp(client, Prop_Send, "m_iHealth", health);
	SetEntProp(client, Prop_Data, "m_iHealth", health);
}

/** Gives overheal and shows the green number. */
static void Rework_Heal(int client, float heal)
{
	int health = GetClientHealth(client);
	int healed = Rework_Overheal(health, Rework_MostHealth(client), heal);
	if (healed <= health)
	{
		return;
	}
	Rework_SetHealth(client, healed);
	Event event = CreateEvent("player_healonhit", true);
	if (event != null)
	{
		event.SetInt("entindex", client);
		event.SetInt("amount", healed - health > 32767 ? 32767 : healed - health);
		event.Fire();
	}
}

static bool Rework_Bleeds(int item)
{
	switch (item)
	{
		// Southern Hospitality, Tribalman's Shiv, Boston Basher, Three-Rune Blade, Wrap Assassin, Flying Guillotine (two)
		case 155, 171, 325, 452, 648, 812, 833:
		{
			return true;
		}
	}
	return false;
}

/** Before a hit: a bleed time that TF2 starts at once. Rework_BleedEnd puts the listed one back. */
void Rework_BleedStart(int client, int attacker, int weapon, int damagecustom)
{
	Rework_BleedEnd(); // only when another plugin stopped the last hit
	if (damagecustom == TF_CUSTOM_BLEEDING || Rework_Item(weapon) == -1)
	{
		return;
	}
	Address stat = TF2Attrib_GetByName(weapon, REWORK_BLEED_TIME);
	if (stat == Address_Null)
	{
		return;
	}
	float listed = TF2Attrib_GetValue(stat);
	float time = Rework_BleedTime(listed, GetGameTime(), attacker == client);
	if (time < listed)
	{
		reworkBleeder = EntIndexToEntRef(weapon);
		reworkBleed = listed;
		TF2Attrib_SetByName(weapon, REWORK_BLEED_TIME, time);
	}
}

static void Rework_BleedEnd()
{
	int weapon = reworkBleeder == -1 ? -1 : EntRefToEntIndex(reworkBleeder);
	reworkBleeder = -1;
	if (weapon != -1)
	{
		TF2Attrib_SetByName(weapon, REWORK_BLEED_TIME, reworkBleed);
	}
}

/**
 * First in OnTakeDamage. Anything but Plugin_Continue is the answer for this hit. The weapon can be missing: the stomp
 * of a Thermal Thruster has none.
 */
Action Rework_Hit(int client, int attacker, int weapon, float &damage, int damagetype, int damagecustom)
{
	reworkRage = -1.0;
	if (damagecustom == TF_CUSTOM_BOOTS_STOMP)
	{
		damage *= REWORK_STOMP;
		return Plugin_Changed;
	}
	if (!Rework_Plays(attacker))
	{
		return Plugin_Continue;
	}
	if (attacker == client)
	{
		if (damagecustom == TF_CUSTOM_FLARE_EXPLOSION && IsPlayerAlive(client))
		{
			// The damage throws the Pyro, so it stays. Rework_AfterHit gives the health back.
			if (!reworkFlare[client])
			{
				reworkFlare[client] = GetClientHealth(client);
			}
			Rework_SetHealth(client, REWORK_FLARE_SAFE);
		}
		return Plugin_Continue;
	}
	if (damagecustom == TF_CUSTOM_BLEEDING)
	{
		if (!Rework_Bleeds(Rework_Item(weapon)))
		{
			return Plugin_Continue;
		}
		damage *= REWORK_BLEED;
		return Plugin_Changed;
	}
	if (damagetype & (DMG_BURN | DMG_PLASMA)) // what TF2 counts as fire
	{
		float factor = Rework_FireHeal(client);
		if (factor > 0.0 && GetClientTeam(attacker) != GetClientTeam(client))
		{
			Rework_Heal(client, damage * factor);
			return Plugin_Handled;
		}
		if (!Rework_Mvm() && TF2_GetPlayerClass(attacker) == TFClass_Pyro
			&& Rework_Item(GetPlayerWeaponSlot(attacker, TFWeaponSlot_Primary)) == 594) // Phlogistinator
		{
			reworkRage = GetEntPropFloat(attacker, Prop_Send, "m_flRageMeter");
		}
	}
	return Plugin_Continue;
}

/** How many times the damage of fire heals this player. 0: fire hurts. */
static float Rework_FireHeal(int client)
{
	if (!Rework_Plays(client) || !IsPlayerAlive(client) || TF2_GetPlayerClass(client) != TFClass_Sniper)
	{
		return 0.0;
	}
	int shield = GetPlayerWeaponSlot_Wearable(client, TFWeaponSlot_Secondary);
	Address stat = Rework_Item(shield) == 231 ? TF2Attrib_GetByName(shield, "dmg taken from fire reduced") : Address_Null;
	return stat == Address_Null ? 0.0 : -TF2Attrib_GetValue(stat);
}

/** True when the attacker's Crit-a-Cola made the hit bigger. */
bool Rework_Cola(int client, int attacker, float &damage)
{
	if (attacker == client || Rework_Mvm() || !Rework_Plays(attacker) || !TF2_IsPlayerInCondition(attacker, TFCond_CritCola)
		|| Rework_Item(GetPlayerWeaponSlot(attacker, TFWeaponSlot_Secondary)) != 163)
	{
		return false;
	}
	damage *= REWORK_COLA;
	return true;
}

/** First in OnTakeDamagePost. */
void Rework_AfterHit(int client, int attacker)
{
	Rework_BleedEnd();
	Rework_FlareEnd(client);
	if (reworkRage >= 0.0 && attacker > 0 && attacker <= MaxClients && IsClientInGame(attacker))
	{
		float rage = GetEntPropFloat(attacker, Prop_Send, "m_flRageMeter");
		if (rage > reworkRage)
		{
			SetEntPropFloat(attacker, Prop_Send, "m_flRageMeter", Rework_Mmmph(reworkRage, rage));
		}
	}
	reworkRage = -1.0;
}

static void Rework_FlareEnd(int client)
{
	int health = reworkFlare[client];
	if (!health)
	{
		return;
	}
	reworkFlare[client] = 0;
	if (IsClientInGame(client) && IsPlayerAlive(client))
	{
		Rework_SetHealth(client, health);
		Rework_Heal(client, float(Rework_MostHealth(client))); // full overheal
	}
}

/** Each frame, for a player in the game, alive or not. */
void Rework_Think(int client, bool takes)
{
	Rework_FlareEnd(client); // only when another plugin stopped the hit
	if (GetGameTime() < reworkNext[client])
	{
		return;
	}
	reworkNext[client] = GetGameTime() + 0.2;
	float health;
	if (takes && IsPlayerAlive(client))
	{
		int heads = GetEntProp(client, Prop_Send, "m_iDecapitations");
		if (heads > 1)
		{
			health = Rework_SwordHealth(client, heads);
		}
	}
	if (health != reworkHeads[client])
	{
		Rework_SetHeads(client, health);
	}
}

static float Rework_SwordHealth(int client, int heads)
{
	int sword = GetPlayerWeaponSlot(client, TFWeaponSlot_Melee);
	switch (Rework_Item(sword))
	{
		case 132, 266, 482, 1082: // Eyelander, Horseless Headless Horsemann's Headtaker, Nessie's Nine Iron, Festive Eyelander
		{
			Address stat = TF2Attrib_GetByName(sword, REWORK_HEALTH);
			return stat == Address_Null ? 0.0 : Rework_HeadHealth(TF2Attrib_GetValue(stat), heads,
				GetPlayerWeaponSlot_Wearable(client, TFWeaponSlot_Primary) != -1);
		}
	}
	return 0.0;
}

static void Rework_SetHeads(int client, float health)
{
	reworkHeads[client] = health;
	if (health > 0.0)
	{
		TF2Attrib_SetByName(client, REWORK_HEADS, health);
	}
	else
	{
		TF2Attrib_RemoveByName(client, REWORK_HEADS);
	}
}

/** A new player in this slot: nothing of the last one. */
void Rework_Join(int client)
{
	reworkHeads[client] = 0.0;
	reworkNext[client] = 0.0;
	reworkFlare[client] = 0;
}

/** A player began a taunt: the Amputator heals. */
void Rework_Taunt(int client)
{
	if (Rework_Plays(client) && Rework_Item(GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon")) == 304)
	{
		CreateTimer(1.0, Timer_ReworkTaunt, GetClientUserId(client), TIMER_REPEAT|TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** TF2 marks the teammates that the taunt heals, so walls and the range count as in TF2. */
public Action Timer_ReworkTaunt(Handle timer, any userid)
{
	int medic = GetClientOfUserId(userid);
	if (!cvarEnabled.BoolValue || !Rework_Plays(medic) || !IsPlayerAlive(medic) || !TF2_IsPlayerInCondition(medic, TFCond_Taunting)
		|| Rework_Item(GetEntPropEnt(medic, Prop_Send, "m_hActiveWeapon")) != 304)
	{
		return Plugin_Stop;
	}
	float from[3], to[3];
	GetClientAbsOrigin(medic, from);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client) || GetClientTeam(client) != GetClientTeam(medic)
			|| !TF2_IsPlayerInCondition(client, TFCond_InHealRadius))
		{
			continue;
		}
		GetClientAbsOrigin(client, to);
		int health = GetClientHealth(client);
		int most = Rework_MostHealth(client);
		if (health < most && GetVectorDistance(from, to) <= REWORK_TAUNT_RANGE)
		{
			Rework_SetHealth(client, health + REWORK_TAUNT_HEAL > most ? most : health + REWORK_TAUNT_HEAL);
		}
	}
	return Plugin_Continue;
}
