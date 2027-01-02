// Where a player's loadout weapons from titan.tf are off: the pure rules that
// titan-robotweapons (weapons kept from MvM, titantf/titan#1648) and
// titan-tf2loadout (TF2 loadouts, #1726) share. No game state here; tests in
// tests/robotweapons-pvp.sp.
#if defined _titan_loadout_off_included
 #endinput
#endif
#define _titan_loadout_off_included

/** Why the loadout weapons are off here. */
enum PvpOff
{
	PvpOff_None = 0,
	/** The mode gives its own weapons, or the player's are part of its rules. */
	PvpOff_Mode,
	/** A ranked or mixed match (TF2's tournament mode). */
	PvpOff_Match,
	PvpOff_Medieval,
	/** Sudden Death with melee weapons only. */
	PvpOff_Melee,
	/** The random loadout event (titan-tf2loadout, #212): everybody has its weapons. */
	PvpOff_Event
};

/** The modes (titan-modes ids) with their own weapons, or rules a stronger weapon breaks. */
static const char s_sPvpOffModes[][] =
{
	"battle-royale", "boss-fight", "deathrun", "dodgeball", "fortress-royale", "freakfortress", "glass-attack",
	"gungame", "huntsman-hell", "jailbreak", "jump", "kart-racing", "mge", "minigames", "mw2", "official-vsh",
	"prop-hunt", "randomizer", "roleplay", "scp-fortress", "slender-fortress", "slide", "smash-fortress", "stop-that-tank",
	"super-zombie-fortress", "tf2ware", "tfgo", "the-hidden", "the-hunted", "warioware", "zombie-mod"
};

/**
 * Those of them where players fight with their own TF2 weapons, which the mode gives its stats (#7056): the weapons of a
 * TF2 loadout come there too, with the same stats. Weapons kept from MvM, custom weapons and the random event do not.
 */
static const char s_sPvpOwnModes[][] = { "freakfortress", "official-vsh" };

stock bool Pvp_IsOwnMode(const char[] mode)
{
	for (int i = 0; i < sizeof(s_sPvpOwnModes); i++)
	{
		if (StrEqual(mode, s_sPvpOwnModes[i]))
		{
			return true;
		}
	}
	return false;
}

stock bool Pvp_IsOffMode(const char[] mode)
{
	for (int i = 0; i < sizeof(s_sPvpOffModes); i++)
	{
		if (StrEqual(mode, s_sPvpOffModes[i]))
		{
			return true;
		}
	}
	return false;
}

/** Whether loadout weapons are off. MvM runs in TF2's tournament mode too: that is no match. */
stock PvpOff Pvp_OffFor(bool mvm, const char[] mode, bool tournament, bool medieval, bool meleeOnly)
{
	if (Pvp_IsOffMode(mode))
	{
		return PvpOff_Mode;
	}
	if (mvm)
	{
		return PvpOff_None;
	}
	if (tournament)
	{
		return PvpOff_Match;
	}
	return medieval ? PvpOff_Medieval : (meleeOnly ? PvpOff_Melee : PvpOff_None);
}

/** The same for the plain TF2 items of a TF2 loadout: on where the players' own weapons are (#7056). */
stock PvpOff Pvp_Tf2OffFor(bool mvm, const char[] mode, bool tournament, bool medieval, bool meleeOnly)
{
	return Pvp_OffFor(mvm, Pvp_IsOwnMode(mode) ? "" : mode, tournament, medieval, meleeOnly);
}

/** The reason in chat. */
stock void Pvp_Reason(PvpOff off, char[] text, int maxlen)
{
	switch (off)
	{
		case PvpOff_Mode: strcopy(text, maxlen, "this game mode has its own weapons or rules");
		case PvpOff_Match: strcopy(text, maxlen, "this is a ranked or mixed match");
		case PvpOff_Medieval: strcopy(text, maxlen, "this map is in Medieval mode");
		case PvpOff_Melee: strcopy(text, maxlen, "Sudden Death is melee only");
		case PvpOff_Event: strcopy(text, maxlen, "a random loadout event is running");
		default: text[0] = '\0';
	}
}
