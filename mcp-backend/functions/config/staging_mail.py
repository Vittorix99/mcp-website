"""Rules of the staging mail window, shared by the sender and the owner command.

Staging sends no mail unless the owner has opened a window. The window expires by itself and a UTC day allows few mails.
Production never reads any of this.
"""
from datetime import datetime, timedelta

COLLECTION = "staging_controls"
DOCUMENT = "mail_window"
DAILY_LIMIT = 10
MAX_WINDOW = timedelta(hours=2)
# The window is written with the owner's clock and read with the server's one.
CLOCK_TOLERANCE = timedelta(minutes=5)


def sent_today(state, now):
    state = state or {}
    if state.get("day") != now.date().isoformat():
        return 0
    sent = state.get("sent")
    # A counter that cannot be trusted counts as exhausted.
    return sent if type(sent) is int and sent >= 0 else DAILY_LIMIT


def refusal(state, now):
    """Why no mail may leave now, or None when one more is allowed. `now` is timezone-aware UTC."""
    open_until = (state or {}).get("open_until")
    if not isinstance(open_until, datetime) or open_until.tzinfo is None or open_until <= now:
        return "mail window closed"
    if open_until - now > MAX_WINDOW + CLOCK_TOLERANCE:
        return "mail window longer than allowed"
    if sent_today(state, now) >= DAILY_LIMIT:
        return "daily mail limit reached"
    return None
