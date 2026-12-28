// titan-consumables: the Grand Finale (titantf/titan#1382), RTD's Firework perk
// on every living player on both teams at once, on the server-wide RTD path of
// rtdall.sp (#1340): RTD servers only (Slots_ModeAllows), never in boss modes
// or Slender Fortress, and the shared server cooldown of the RTD items
// (titan_consumables_rtdall_cooldown). On top of that it goes off once per map
// on each server, and never during setup or between MvM waves. Players
// already in a roll keep theirs and are not counted (RtdAll_Force).

#define FINALE_TOKEN "firework"
#define FINALE_SOUND "ui/itemcrate_smash_ultrarare_short.wav"
#define FINALE_COLOR "FFB52E"

static bool s_bFinaleUsed; // once per map on each server, reset in Finale_Precache

void Finale_Precache()
{
	PrecacheSound(FINALE_SOUND);
	s_bFinaleUsed = false;
}

/** Setup time, or MvM between waves (or before the first): the fireworks wait for the fight. */
static bool Finale_NotFighting()
{
	if (GameRules_GetProp("m_bInSetup") != 0)
	{
		return true;
	}
	return Gamemode_PlayingMvM() && GameRules_GetRoundState() != RoundState_RoundRunning;
}

/** Refusals before the consume: the item is not spent. */
bool Finale_CheckUsable(int client)
{
	int targets[MAXPLAYERS + 1];
	RtdPerk perk;
	if (Gamemode_IsBossMode() || Gamemode_IsSF2())
	{
		Titan_PrintPlain(client, "\x07FF4040You cannot use this item here. The item was not consumed.");
	}
	else if (s_bFinaleUsed)
	{
		Titan_PrintPlain(client, "\x07FF4040The Grand Finale was already launched on this map. The item was not consumed.");
	}
	else if (Finale_NotFighting())
	{
		Titan_PrintPlain(client, "\x07FF4040The Grand Finale waits for the fight: not during setup or between MvM waves. The item was not consumed.");
	}
	else if (RtdAll_CooldownLeft() > 0)
	{
		Cons_PrintCooldown(client, "server-wide RTD item", RtdAll_CooldownLeft());
	}
	else if (RtdAll_Targets(targets) == 0)
	{
		Titan_PrintPlain(client, "\x07FF4040Nobody is alive to launch right now. The item was not consumed.");
	}
	else if (!RtdAll_FindPerk(FINALE_TOKEN, perk))
	{
		Titan_PrintPlain(client, "\x07FF4040The Firework perk is turned off on this server. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume: Fireworks on every living player. False = refund. */
bool Finale_Apply(int client)
{
	int targets[MAXPLAYERS + 1];
	int count = RtdAll_Targets(targets);
	RtdPerk perk;
	if (!RtdAll_Available() || s_bFinaleUsed || Finale_NotFighting() || RtdAll_CooldownLeft() > 0 || count == 0
		|| Gamemode_IsBossMode() || !RtdAll_FindPerk(FINALE_TOKEN, perk))
	{
		return false;
	}
	int launched = 0;
	for (int i = 0; i < count; i++)
	{
		if (RtdAll_Force(targets[i], perk.token))
		{
			launched++;
		}
	}
	if (launched == 0)
	{
		return false; // everyone was already in a roll: refunded, the map keeps its finale
	}
	s_bFinaleUsed = true;
	RtdAll_MarkUsed();
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s launched the \x07%sGrand Finale\x01!", name, FINALE_COLOR);
	EmitSoundToAll(FINALE_SOUND);
	PrintCenterTextAll("Grand Finale!");
	LogMessage("Grand Finale: %L launched it, %d players got Fireworks", client, launched);
	return true;
}
