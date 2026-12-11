// titan-consumables: consumables whose effect is a command of another game
// mode plugin (legacy consumable/{pocketrtd,escapeticket,entryticket,
// juggernautdisc,drtrager,queuecutter,ssfss,slenderspecial,kickyourself}.sp).

#define SOUND_TICKET "Titan2.1/Content/Items/1/4.mp3"

void Bridge_Precache()
{
	PrecacheSound(SOUND_TICKET, true);
}

/** Run the bridge command of `fn`. False when the item has no bridge here. */
bool Bridge_Apply(int client, const char[] fn)
{
	int userid = GetClientUserId(client);
	char steam3[32];
	GetClientAuthId(client, AuthId_Steam3, steam3, sizeof(steam3));
	if (StrEqual(fn, "Item_PocketRTD"))
	{
		ServerCommand("sm_forcertd #%d", userid);
	}
	else if (StrEqual(fn, "Item_EscapeTicket"))
	{
		ServerCommand("sm_sf2_force_escape #%d", userid);
		EmitSoundToAll(SOUND_TICKET, client, SNDCHAN_BODY, _, _, 1.0, 100);
	}
	else if (StrEqual(fn, "Item_EntryTicket"))
	{
		ServerCommand("sm_sf2_setplaystate #%d 1", userid);
		EmitSoundToAll(SOUND_TICKET, client, SNDCHAN_BODY, _, _, 1.0, 100);
	}
	else if (StrEqual(fn, "Item_JuggernautDisc"))
	{
		ServerCommand("sm_juggernaut \"%s\"", steam3);
	}
	else if (StrEqual(fn, "Item_DrTrager"))
	{
		ServerCommand("sf2_boss_profile_override drtrager");
	}
	else if (StrEqual(fn, "Item_QueueCutter"))
	{
		if (Gamemode_IsFF2())
		{
			ServerCommand("ff2_addpoints #%d 25", userid);
		}
		else if (Gamemode_IsVSH())
		{
			ServerCommand("hale_addpoints #%d 25", userid);
		}
		else
		{
			return false;
		}
	}
	else if (StrEqual(fn, "Item_SSfSS"))
	{
		char command[64];
		g_cvSsfssCommand.GetString(command, sizeof(command));
		if (command[0] == '\0')
		{
			return false;
		}
		ServerCommand("%s \"%s\"", command, steam3);
	}
	else if (StrEqual(fn, "Item_Slender_SpecialRound"))
	{
		ServerCommand("sf2_specialround_forceenable 1");
	}
	else if (StrEqual(fn, "Item_KickYourself"))
	{
		ServerCommand("sm_kick #%d \"You kicked yourself\"", userid);
	}
	else
	{
		return false;
	}
	return true;
}
