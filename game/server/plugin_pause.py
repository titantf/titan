"""No plugin update in the minutes of a New Year show (titantf/titan#2770).

Midnight comes round the world 27 times, on every full hour from 31 December 10:00 UTC (UTC+14) to 1 January 12:00 UTC
(UTC-12), and the servers play a show at each (titan-seasonal/newyear_pure.sp). From 10 minutes before to 10 minutes after
each one nothing is pulled and no empty server is reloaded; the next run after that does it. Rollbacks are never held.
An urgent fix goes out anyway: `sudo touch /etc/plugin-pull/now` on that server. It counts for an hour, then by itself no more.
"""
import datetime, os, time

FIRST_ZONE = 14  # hours ahead of UTC of the first midnight
SHOWS = 27
AROUND = 600  # seconds before and after a show
URGENT = "/etc/plugin-pull/now"
URGENT_FOR = 3600


def until(now):
    """The unix time at which the pause that holds at `now` ends, or None when no show is near."""
    year = datetime.datetime.fromtimestamp(now, datetime.timezone.utc).year
    for turn in (year, year + 1):
        midnight = datetime.datetime(turn, 1, 1, tzinfo=datetime.timezone.utc).timestamp()
        since = now - (midnight - FIRST_ZONE * 3600 - AROUND)
        if 0 <= since < SHOWS * 3600 and since % 3600 < 2 * AROUND:
            return int(now - since % 3600 + 2 * AROUND)
    return None


def urgent(now):
    """Root asked for updates in spite of the shows, less than an hour ago."""
    try:
        return 0 <= now - os.stat(URGENT).st_mtime < URGENT_FOR
    except OSError:
        return False


def held(now=None):
    """The line for the journal when updates wait for a show now, else None."""
    now = time.time() if now is None else now
    end = until(now)
    if end is None or urgent(now):
        return None
    return f"New Year show: updates wait until {time.strftime('%H:%M', time.gmtime(end))} UTC (urgent: touch {URGENT})"
