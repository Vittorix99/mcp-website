from utils.templates_mail.assets import resolve_logo_url


def test_email_header_uses_the_logo_with_its_own_background(monkeypatch):
    # A configured black logo must not override it: it disappears on the dark email header.
    monkeypatch.setenv("MAILERSEND_LOGO_URL", "https://example.invalid/logonew.png")
    url = resolve_logo_url()
    assert url.startswith("https://firebasestorage.googleapis.com/v0/b/") and "logos%2Femail-logo-ink.png" in url
