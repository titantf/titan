// titan-consumables: the Medal Shower (titantf/titan#935). Ten ordinary floor
// XP badges burst out around the user through titan-supply's
// TitanSupply_DropXpBadges (the floor badges of #931, source `drop`). Anyone
// can grab them, the user included, and each pickup is an ordinary
// `economy.loot` xpBadge, so it counts toward the normal hourly xpBadge cap.
// Refused (not spent) while dead, when titan-supply is not loaded and during
// the server cooldown (titan_consumables_medalshower_cooldown, from the last
// shower). Off in MvM, Attack on Teufort and Dodgeball (Slots_ModeAllows).

#define MEDAL_SHOWER_COUNT 10
#define MEDAL_SHOWER_NATIVE "TitanSupply_DropXpBadges"
#define MEDAL_SHOWER_SOUND "ui/itemcrate_smash_ultrarare_short.wav"

static int s_iMedalShowerAt; // GetTime() of the last shower on this server (0 = never)

void Medal_Precache()
{
	PrecacheSound(MEDAL_SHOWER_SOUND);
}

/** titan-supply is loaded and has the floor badge native. */
static bool Medal_Available()
{
	return GetFeatureStatus(FeatureType_Native, MEDAL_SHOWER_NATIVE) == FeatureStatus_Available;
}

/** Seconds until anyone on this server can use a Medal Shower again (0 = now). */
static int Medal_CooldownLeft()
{
	return Cons_CooldownLeft(s_iMedalShowerAt, g_cvMedalShowerCooldown);
}

/** Refusals before the consume: the Medal Shower is not spent. */
bool Medal_CheckUsable(int client)
{
	if (Cons_RefusePayless(client, "Medal Shower"))
	{
		return false;
	}
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive to use this. The item was not consumed.");
	}
	else if (!Medal_Available())
	{
		Titan_PrintPlain(client, "\x07FF4040Medal Showers are not available on this server right now. The item was not consumed.");
	}
	else if (Medal_CooldownLeft() > 0)
	{
		Cons_PrintCooldown(client, "Medal Shower", Medal_CooldownLeft());
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume: ten XP badges around the user. False = refund. */
bool Medal_Apply(int client)
{
	if (!IsPlayerAlive(client) || !Medal_Available() || Medal_CooldownLeft() > 0)
	{
		return false;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	if (!TitanSupply_DropXpBadges(pos, MEDAL_SHOWER_COUNT))
	{
		return false;
	}
	s_iMedalShowerAt = GetTime();
	EmitSoundToAll(MEDAL_SHOWER_SOUND, client);
	pos[2] += 40.0;
	Cons_Particle(pos, PARTY_CONFETTI, 3.0);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s used a \x07FFD700Medal Shower\x01: %d XP badges are up for grabs!", name, MEDAL_SHOWER_COUNT);
	LogMessage("Medal Shower: %L dropped %d XP badges", client, MEDAL_SHOWER_COUNT);
	return true;
}
