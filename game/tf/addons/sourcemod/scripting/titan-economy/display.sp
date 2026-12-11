// Chat/hint formatting shared by the economy modules (legacy
// PrintItemMessage(All), FormatNotificationMessage, GetRarityColor,
// FormatNumberFloat). Text is plugin-controlled; player names are passed as
// arguments, never as format strings.

// Display_RarityColor, Display_Xp and Display_Progression are in pure.sp.

/** "<name> has <method>: " prefix of item/loot announcements. */
void Display_Notification(int client, const char[] method, char[] out, int maxlen)
{
	Format(out, maxlen, "\x0799CCFF%N \x07FFFFFFhas %s: ", client, method);
}

/** Announcement to every human who enabled item notifications. */
void Display_ItemMessageAll(const char[] text)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Economy_IsHuman(i) && g_bItemNotify[i])
		{
			PrintToChat(i, "\x01%s", text);
		}
	}
}

/** Announcement to one client (item notifications on). */
void Display_ItemMessage(int client, const char[] text)
{
	if (Economy_IsHuman(client) && g_bItemNotify[client])
	{
		PrintToChat(client, "\x01%s", text);
	}
}

/** Legacy Client_NotInScore: the scoreboard is not held open. */
bool Display_NotInScore(int client)
{
	return (GetClientButtons(client) & IN_SCORE) == 0;
}
