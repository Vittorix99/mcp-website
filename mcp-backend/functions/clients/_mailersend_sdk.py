"""
MailerSend SDK access, loaded on first use so admin reads do not import it at startup.
When the mailersend package is not installed, `_mailersend_stub` is used instead.
"""


def _sdk():
    try:
        import mailersend as sdk
    except ImportError:
        from clients import _mailersend_stub as sdk
    return sdk


def EmailBuilder():
    return _sdk().EmailBuilder()


def MailerSendClient(*args, **kwargs):
    return _sdk().MailerSendClient(*args, **kwargs)
