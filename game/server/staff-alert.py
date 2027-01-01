#!/usr/bin/env python3
"""Tell titan staff on Discord about this game server (titantf/titan#1339).

    staff-alert.py KIND MESSAGE [AT] < log lines     AT: when it happened, Unix time (default: now). KIND: stacOff, stacReloaded, stacBack, gamedata, diskFull,
                                                updateFailed, files, helperFailed, site
    staff-alert.py detections < report           what the anti-cheat saw a player do, JSON (titantf/titan#2911)

The alert goes to our own API (POST /server/staff-alert) with this server's API key, and the API posts it as the
titan.tf bot, so no Discord secret is needed here. stac-watch.py, tf2-update.sh,
health-check.sh and files-check.py call this as root.
When the API cannot be reached or did not send it, the staff webhook in /srv/titan/secrets/staff-webhook (root,
600) is used if there is one: an anti-cheat alert must not wait for the website. Exit 1: nobody was told.
KIND site (the website is down, or works again) goes to the webhook at once.
Detections name a player, so they go to our API only (POST /server/anticheat-detections), once: exit 1 means try
later (the same report is never counted twice), 2 that the API does not take it.
"""
import json, os, re, sys, time, urllib.error, urllib.request

ENV = "/etc/titan/server.env"
TOKEN = "/srv/titan/secrets/api-token"
WEBHOOK = "/srv/titan/secrets/staff-webhook"
TRIES, PAUSE, TIMEOUT = 2, 5.0, 10    # tf2-update.sh runs this before the game starts: 25 s at most, then the webhook
LATE = 300    # seconds after which the webhook says when it happened; the API always does
LINES, LINE_MAX, MESSAGE_MAX = 12, 300, 500    # the limits of packages/game-contract server-staff-alert.ts
ADDRESS = re.compile(r"(?<!\d)\d{1,3}(?:\.\d{1,3}){3}(?!\d)")    # the same as the API (ip-bans.ts IPV4_IN_TEXT)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """The key goes to our API only, never to where an answer points."""

    def redirect_request(self, *args, **kwargs):
        return None


def first_line(path):
    try:
        with open(path) as f:
            return f.readline().strip()
    except OSError:
        return ""


def api_url(path):
    try:
        with open(ENV) as f:
            m = re.search(r"^TITAN_API_URL=[\"']?(https://[^\s\"']+)", f.read(), re.M)
    except OSError:
        return ""
    return m.group(1).rstrip("/") + "/server/" + path if m else ""


def post(url, body, headers):
    req = urllib.request.Request(url, json.dumps(body).encode(), {
        "Content-Type": "application/json", "User-Agent": "titan-staff-alert", **headers})
    urllib.request.build_opener(NoRedirect).open(req, timeout=TIMEOUT).close()


def say(text):
    print(text, flush=True)    # never an address or a key


def clean(text):
    return ADDRESS.sub("[address]", text)


def key():
    return re.sub(r"[^A-Za-z0-9_-]", "", first_line(TOKEN))


def by_api(kind, message, log, at):
    url, token = api_url("staff-alert"), key()
    if not (url and token):
        return False
    body = {"at": at, "kind": kind, "log": log, "message": message}
    for n in range(TRIES):
        if n:
            time.sleep(PAUSE)
        try:
            post(url, body, {"Authorization": "Bearer " + token})    # the same "at" again is never posted twice
            return True
        except Exception as e:  # noqa: BLE001 - the webhook is next
            say(f"staff alert by the API failed: {type(e).__name__} {getattr(e, 'code', '')}".rstrip())
    return False


def by_webhook(message, log):
    url = first_line(WEBHOOK)
    if not url.startswith("https://"):
        return False
    lines = "\n".join(log).replace("`", "'")[-1200:]
    text = message + (f"\n```\n{lines}\n```" if lines else "")
    try:
        post(url, {"content": text, "allowed_mentions": {"parse": []}}, {})
        return True
    except Exception as e:  # noqa: BLE001 - said in the journal
        say(f"staff alert by the webhook failed: {type(e).__name__}")
        return False


def send(kind, message, log=(), at=None):
    now = int(time.time())
    at = now if at is None else min(at, now)
    message = clean(message)[:MESSAGE_MAX]
    log = [clean(line)[-LINE_MAX:] for line in log if line.strip()][-LINES:]
    if kind != "site" and by_api(kind, message, log, at):
        return "bot"
    if now - at > LATE:
        message += time.strftime(" (at %d %b %H:%M UTC)", time.gmtime(at))
    return "webhook" if by_webhook(message, log) else None


def detections(report):
    """The exit code."""
    url, token = api_url("anticheat-detections"), key()
    if not (url and token):
        return 1
    try:
        post(url, report, {"Authorization": "Bearer " + token})
        return 0
    except urllib.error.HTTPError as e:
        say(f"detections refused: {e.code}")
        return 2 if e.code in (400, 403, 413, 422) else 1
    except Exception as e:  # noqa: BLE001 - stac-watch.py tries again
        say(f"detections not sent: {type(e).__name__}")
        return 1


def main():
    if sys.argv[1:] == ["detections"]:
        sys.exit(detections(json.load(sys.stdin)))
    if len(sys.argv) not in (3, 4) or not "".join(sys.argv[3:] or "0").isdecimal():
        sys.exit(__doc__)
    how = send(sys.argv[1], sys.argv[2], sys.stdin.read().splitlines(), *map(int, sys.argv[3:]))
    say(f"staff alert sent by the {how}" if how else "staff alert: nobody was told")
    sys.exit(0 if how else 1)


if __name__ == "__main__":
    main()
