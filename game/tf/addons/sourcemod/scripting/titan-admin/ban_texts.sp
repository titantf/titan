// titan-admin: what the admin and everyone read about an in-game ban (bans.sp).
//
// Everyone reads "struck by the ban hammer" only when the website has the ban
// (#5086). A ban that counts on this server only, or not at all, is told to the
// admin with the reason and where to ban the player instead.

/** Names of a target without one: a ban by address or by SteamID. */
#define BAN_NAME_ADDRESS "That address"
#define BAN_NAME_PLAYER "The player"

/** Legacy titan/event.sp ban message. The player is gone by now: both names are from before the kick. */
void Bans_Announce(const char[] styled, const char[] name)
{
	if (styled[0] == '\0')
	{
		return; // a ban by address or SteamID has no line for everyone
	}
	Titan_PrintNamed(0, "%s has been struck by the ban hammer", styled);
	PrintCenterTextAll("%s has been struck by the ban hammer", name);
}

/** The ban was not sent, so SourceMod bans on this server only: the admin and the log say so. */
void Bans_LocalOnly(int actor, const char[] name)
{
	bool human = Admin_IsHuman(actor);
	LogMessage("the ban of %s by \"%L\" counts on this server only (%s)", name, human ? actor : 0, Admin_CanEmit() ? "not sent" : "this server has no `admin` capability");
	if (human)
	{
		Bans_TellFailed(actor, name, Admin_CanEmit() ? "the ban was not sent to the website" : "the website takes no bans from this server", true, "titan.tf/admin/users");
	}
}

/** Tell the admin what a ban the website does not have is worth, why, and where to give it. */
static void Bans_TellFailed(int actor, const char[] name, const char[] why, bool here, const char[] page)
{
	PrintToChat(actor, "%s%s is %s: %s.", TITAN_CHAT_TAG, name, here ? "banned on this server only" : "NOT banned", why);
	PrintToChat(actor, "%sTo ban on every server, use %s.", TITAN_CHAT_TAG, page);
}

/** The website has no answer yet: the player is kept out here (IpBans_Hold) and the ban stays queued. */
void Bans_TellQueued(int actor, const char[] name)
{
	if (actor == 0)
	{
		return;
	}
	PrintToChat(actor, "%sNo answer from the website yet. %s stays out of this server, and the ban is sent again.", TITAN_CHAT_TAG, name);
	PrintToChat(actor, "%sUntil then the other servers do not know the ban. Check it later on titan.tf.", TITAN_CHAT_TAG);
}

/** The website has the ban. */
void Bans_TellRecorded(int actor, JSONObject result)
{
	if (actor == 0)
	{
		return;
	}
	if (result != null && result.HasKey("capped") && result.GetBool("capped"))
	{
		// In-game bans are capped to 7 days; longer ones are a website action.
		PrintToChat(actor, "%sThe ban was recorded on the website for 7 days (in-game bans are capped; extend it on the website).", TITAN_CHAT_TAG);
	}
	else
	{
		PrintToChat(actor, "%sThe ban was recorded on the website.", TITAN_CHAT_TAG);
	}
}

/** The website refused the ban or could not be reached. The parameters are the ones of Bans_Pack. */
void Bans_TellNotRecorded(int actor, TitanEventStatus status, const char[] code, const char[] name, const char[] fallback, bool local)
{
	// An address stays out of the log.
	LogMessage("the website did not record the ban of %s (%s)", IpBans_IsPublic(fallback) ? name : fallback, code[0] != '\0' ? code : "offline");
	if (actor == 0)
	{
		return;
	}
	bool refused = status == TitanEvent_Rejected;
	char why[128];
	strcopy(why, sizeof(why), "the website can not be reached");
	if (refused)
	{
		Bans_RefusalText(code, why, sizeof(why));
	}
	// sm_addban and SourceBans++ (no `fallback`) keep a ban of their own, also after a refusal.
	bool here = !refused || local || fallback[0] == '\0';
	Bans_TellFailed(actor, name, why, here, StrEqual(name, BAN_NAME_ADDRESS) ? "titan.tf/admin/ip-bans" : "titan.tf/admin/users");
}

/** The website's refusal code in plain words. */
static void Bans_RefusalText(const char[] code, char[] text, int maxlen)
{
	if (StrEqual(code, "ACTOR_NOT_ESTABLISHED"))
	{
		strcopy(text, maxlen, "you joined this server less than 2 minutes ago, so wait a moment and try again");
	}
	else if (StrEqual(code, "RATE_LIMITED"))
	{
		strcopy(text, maxlen, "you gave too many bans in game this hour");
	}
	else if (StrEqual(code, "FORBIDDEN"))
	{
		strcopy(text, maxlen, "your staff role can not ban");
	}
	else if (StrEqual(code, "OUTSIDE_STAFF_SCOPE"))
	{
		strcopy(text, maxlen, "your staff role does not cover every server");
	}
	else if (StrEqual(code, "FORBIDDEN_TYPE"))
	{
		strcopy(text, maxlen, "the website takes no bans from this server");
	}
	else if (StrEqual(code, "TARGET_IMMUNE"))
	{
		strcopy(text, maxlen, "their staff role is not below yours");
	}
	else if (StrEqual(code, "NOT_PRESENT"))
	{
		strcopy(text, maxlen, "they were not on this server in the last hour");
	}
	else if (StrEqual(code, "SELF"))
	{
		strcopy(text, maxlen, "you can not ban yourself");
	}
	else
	{
		FormatEx(text, maxlen, "the website refused it (%s)", code[0] != '\0' ? code : "no reason given");
	}
}
