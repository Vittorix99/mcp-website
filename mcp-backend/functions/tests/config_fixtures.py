"""Synthetic complete cloud profiles; never used for real provider calls."""


def cloud_environment(environment):
    env = {
        "MCP_ENV": environment,
        "PAYPAL_CLIENT_ID": "fake-public-client",
        "PAYPAL_CLIENT_SECRET": "fake-private-secret",
        "MAILERSEND_API_KEY": "fake-mail-key",
        "MAILERSEND_FROM_EMAIL": "sender@example.test",
        "PASS2U_API_KEY": "fake-wallet-key",
        "SOUNDCLOUD_CLIENT_ID": "fake-radio-client",
        "SOUNDCLOUD_CLIENT_SECRET": "fake-radio-secret",
    }
    if environment == "production":
        # Production runs the real gender provider (environment_catalog.json); staging uses the fake.
        env["GENDER_API_KEY"] = "fake-gender-key"
    return env
