import base64
import os
from pathlib import Path

_ASSETS_DIR = Path(__file__).resolve().parent.parent.parent / "assets"
_DEFAULT_WEBSITE_URL = "https://musiconnectingpeople.com"


def _load_asset_as_data_uri(filename: str) -> str:
    path = _ASSETS_DIR / filename
    if path.exists():
        data = base64.b64encode(path.read_bytes()).decode("ascii")
        return f"data:image/png;base64,{data}"
    return ""


DEFAULT_INSTAGRAM_URL = "https://www.instagram.com/musiconnectingpeople_/"


def resolve_logo_url() -> str:
    """Header logo of every email: the white wordmark on its own ink background, so mail clients that recolour
    the layout in dark mode cannot make it disappear. Stored under the publicly readable logos/ folder."""
    from config.runtime_settings import get_runtime_policy

    bucket = get_runtime_policy().firebase.storage_bucket
    return f"https://firebasestorage.googleapis.com/v0/b/{bucket}/o/logos%2Femail-logo-ink.png?alt=media"


def resolve_instagram_url() -> str:
    return (os.getenv("INSTAGRAM_URL") or DEFAULT_INSTAGRAM_URL).strip()


def resolve_logo_black_url() -> str:
    return _load_asset_as_data_uri("logo_white.png")


def _resolve_public_asset_url(filename: str, env_key: str) -> str:
    explicit_url = (os.getenv(env_key) or "").strip()
    if explicit_url and explicit_url != "#":
        return explicit_url

    website_base = (
        os.getenv("WEBSITE_URL")
        or os.getenv("PUBLIC_WEBSITE_URL")
        or os.getenv("MCP_WEBSITE_URL")
        or _DEFAULT_WEBSITE_URL
    )
    website_base = (website_base or "").strip().rstrip("/")
    if website_base and website_base != "#":
        return f"{website_base}/{filename.lstrip('/')}"

    return ""


def resolve_apple_wallet_url() -> str:
    return _resolve_public_asset_url("apple_wallet.png", "APPLE_WALLET_BUTTON_URL") or _load_asset_as_data_uri(
        "apple_wallet.png"
    )


def resolve_google_wallet_url() -> str:
    return _resolve_public_asset_url("google_wallet.png", "GOOGLE_WALLET_BUTTON_URL") or _load_asset_as_data_uri(
        "google_wallet.png"
    )
