// A Soldier's banner charges slower from the damage he deals, for the lists that say so (titantf/titan#4710).
//
// The game's own attribute "rage giving scale" on the banner says how much of the charge stays: 0.6 is 60%. The game
// itself reads it from the player who is hit, never from the one with the banner, so the list alone changes nothing.
//
// tf2x10.sp includes this file and calls Banner_MapStart, Banner_BeforeHit and Banner_AfterHit.

#define BANNER_SCALE "rage giving scale"
#define BANNER_FULL  100.0
#define BANNER_HIT   6.0 // the game gives one point of charge for this much damage

static float g_fBannerCharge[MAXPLAYERS + 1] = { -1.0, ... }; // before the hit; -1: no hit of a Soldier
static bool g_bBannerSeen; // the log has its line of this map

void Banner_MapStart()
{
	g_bBannerSeen = false;
}

/** A hit is on its way: how full the attacker's banner is now. */
void Banner_BeforeHit(int client, int attacker)
{
	if (attacker < 1 || attacker > MaxClients)
	{
		return;
	}
	bool soldier = attacker != client && IsClientInGame(attacker) && TF2_GetPlayerClass(attacker) == TFClass_Soldier;
	g_fBannerCharge[attacker] = soldier ? GetEntPropFloat(attacker, Prop_Send, "m_flRageMeter") : -1.0;
}

/** The game has charged the banner for the hit: takes back what the list does not give. */
void Banner_AfterHit(int client, int attacker, float damage)
{
	if (attacker < 1 || attacker > MaxClients || attacker == client || g_fBannerCharge[attacker] < 0.0)
	{
		return;
	}
	float before = g_fBannerCharge[attacker];
	g_fBannerCharge[attacker] = -1.0;
	if (!IsClientInGame(attacker))
	{
		return;
	}
	float now = GetEntPropFloat(attacker, Prop_Send, "m_flRageMeter");
	float scale = now > before ? Banner_Scale(attacker) : 1.0;
	if (scale == 1.0)
	{
		return;
	}

	float gain = now - before;
	// The meter stops at 100. What went over it counts too, or a banner that is nearly full would never get full.
	if (now >= BANNER_FULL && damage / BANNER_HIT > gain)
	{
		gain = damage / BANNER_HIT;
	}
	float charge = before + gain * scale;
	SetEntPropFloat(attacker, Prop_Send, "m_flRageMeter", charge < BANNER_FULL ? charge : BANNER_FULL);

	if (!g_bBannerSeen)
	{
		g_bBannerSeen = true;
		LogMessage("Banner: hits charge it at %.0f%% (titantf/titan#4710)", scale * 100.0);
	}
}

/** The banner's own number; 1.0 without a banner or without the attribute. */
static float Banner_Scale(int client)
{
	int banner = GetPlayerWeaponSlot(client, TFWeaponSlot_Secondary);
	char classname[32];
	if (banner == -1 || !GetEntityClassname(banner, classname, sizeof(classname)) || !StrEqual(classname, "tf_weapon_buff_item"))
	{
		return 1.0;
	}
	Address attribute = TF2Attrib_GetByName(banner, BANNER_SCALE);
	return attribute != Address_Null ? TF2Attrib_GetValue(attribute) : 1.0;
}
