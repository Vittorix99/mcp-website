import os
import sys
import logging
import json
import importlib

# === Path setup (solo se necessario per import locali) ===
sys.path.append(os.path.abspath(os.path.dirname(__file__)))

# === Logging config ===
_log_level_name = os.environ.get("LOG_LEVEL", "INFO").upper()
logging.basicConfig(level=getattr(logging, _log_level_name, logging.INFO))
logger = logging.getLogger("main")

# === Environment loading ===
from config import load_environment
from config.function_secrets import startup_settings, configure_runtime_identity
from config.runtime_settings import safe_runtime_summary

load_environment()
runtime_settings = startup_settings()
configure_runtime_identity(runtime_settings)
logger.info("Runtime configuration: %s", json.dumps(safe_runtime_summary(runtime_settings)))

# === Firebase Config ===
from firebase_admin import credentials, firestore, auth
from config.firebase_config import db, bucket, cors

# === Exported functions, by defining module (the single source for Firebase discovery and the API contracts) ===
EXPORTS = {
    "api.public.deployment_api": ("deployment_health",),
    "api.public.contact_api": ("contact_us",),
    "api.public.newsletter_api": ("newsletter_signup",),
    "api.public.settings_api": ("get_setting", "get_membership_price_public"),
    "api.public.sender_webhook_api": ("sender_webhook",),
    "api.public.event_payment_api": ("create_order_event", "capture_order_event"),
    "api.public.events_api": ("get_event_by_id", "get_next_event", "get_all_events", "get_event_guide"),
    "api.public.discount_code_public_api": ("validate_discount_code",),
    "api.public.events_tickets_api": ("check_participants",),
    "api.public.radio_public_api": (
        "get_published_radio_episodes",
        "get_latest_radio_episode",
        "get_radio_episode",
        "get_radio_seasons",
    ),
    "api.admin.newsletter_api": (
        "admin_get_newsletter_signups",
        "admin_delete_newsletter_signup",
        "admin_update_newsletter_signup",
        "admin_get_newsletter_consents",
    ),
    "api.admin.messages_api": ("get_messages", "delete_message", "reply_to_message"),
    "api.admin.events_api": (
        "admin_create_event",
        "admin_update_event",
        "admin_delete_event",
        "admin_get_all_events",
        "admin_get_event_by_id",
        "admin_get_event_guide",
        "admin_update_event_guide",
        "admin_toggle_guide_published",
    ),
    "api.admin.location_api": (
        "admin_get_event_location",
        "admin_update_event_location",
        "admin_toggle_location_published",
    ),
    "api.admin.members_auth_api": ("provision_member_accounts", "provision_single_member_account"),
    "api.member.member_api": (
        "member_get_me",
        "member_get_events",
        "member_get_purchases",
        "member_get_ticket",
        "member_patch_preferences",
    ),
    "api.member.location_api": ("member_get_event_location",),
    "api.admin.discount_code_api": (
        "admin_create_discount_code",
        "admin_list_discount_codes",
        "admin_get_discount_code",
        "admin_update_discount_code",
        "admin_disable_discount_code",
    ),
    "api.admin.participants_api": (
        "get_participants_by_event",
        "get_participant",
        "create_participant",
        "update_participant",
        "delete_participant",
        "send_location",
        "send_location_to_all",
        "send_ticket",
        "send_omaggio_emails",
    ),
    "api.admin.members_api": (
        "get_membership",
        "get_memberships",
        "create_membership",
        "merge_memberships",
        "update_membership",
        "delete_membership",
        "renew_membership",
        "send_membership_card",
        "get_membership_events",
        "get_membership_purchases",
        "get_membership_price",
        "set_membership_price",
        "get_memberships_report",
        "get_wallet_model",
        "set_wallet_model",
        "create_wallet_pass",
        "invalidate_wallet_pass",
    ),
    "api.admin.purchases_api": (
        "get_purchase",
        "get_all_purchases",
        "create_purchase",
        "update_purchase_status",
        "delete_purchase",
    ),
    "api.admin.order_recovery_api": ("recover_order_event",),
    "triggers.registration_trigger": ("on_participant_created", "on_membership_created"),
    "api.admin.stats_api": (
        "admin_get_general_stats",
        "admin_get_dashboard_snapshot",
        "admin_get_analytics_event_snapshot",
        "admin_get_analytics_global_snapshot",
        "admin_get_analytics_events_index",
        "admin_get_entrance_flow",
        "admin_get_sales_over_time",
        "admin_get_audience_retention",
        "admin_get_revenue_breakdown",
        "admin_get_event_funnel",
        "admin_get_gender_distribution",
        "admin_get_age_distribution",
        "admin_get_membership_trend",
        "admin_get_dashboard_kpis",
        "admin_rebuild_analytics",
    ),
    "api.admin.setting_api": ("get_settings", "set_settings"),
    "api.admin.radio_seasons_api": (
        "admin_get_radio_seasons",
        "admin_create_radio_season",
        "admin_get_radio_season",
        "admin_update_radio_season",
        "admin_delete_radio_season",
    ),
    "api.admin.radio_episodes_api": (
        "admin_get_radio_episodes",
        "admin_create_radio_episode",
        "admin_get_radio_episode",
        "admin_update_radio_episode",
        "admin_delete_radio_episode",
        "admin_publish_radio_episode",
        "admin_unpublish_radio_episode",
    ),
    "triggers.jobs_trigger": ("process_send_location_job", "process_analytics_rebuild_job"),
    "triggers.new_year_trigger": ("invalidate_memberships_new_year",),
    "triggers.cleanup_trigger": ("cleanup_stale_data",),
    "triggers.analytics_trigger": (
        "on_purchase_written",
        "on_participant_written",
        "on_entrance_scan_written",
        "on_membership_written",
        "rebuild_analytics_nightly",
    ),
    "api.entrance.entrance_api": (
        "entrance_generate_scan_token",
        "entrance_verify_scan_token",
        "entrance_deactivate_scan_token",
        "entrance_manual_entry",
        "entrance_validate",
    ),
    "api.admin.sender.subscribers_api": (
        "admin_sender_subscribers",
        "admin_sender_subscriber_groups",
        "admin_sender_subscriber_events",
    ),
    "api.admin.sender.groups_api": ("admin_sender_groups", "admin_sender_group_subscribers"),
    "api.admin.sender.campaigns_api": (
        "admin_sender_campaigns",
        "admin_sender_campaign_send",
        "admin_sender_campaign_schedule",
        "admin_sender_campaign_copy",
        "admin_sender_campaign_stats",
    ),
    "api.admin.sender.fields_api": ("admin_sender_fields",),
    "api.admin.sender.segments_api": ("admin_sender_segments", "admin_sender_segment_subscribers"),
    "api.admin.sender.transactional_api": ("admin_sender_transactional", "admin_sender_transactional_send"),
}

# A deployed function is its own service: it imports only the module that defines it, so a cold start does not pay
# for the whole backend. Anything else - deploy-time discovery (ADMIN_PORT), tests, an unknown target - loads all.
_target = os.environ.get("FUNCTION_TARGET") if os.environ.get("K_SERVICE") and not os.environ.get("ADMIN_PORT") else None
# Functions that render tickets: they load the PDF libraries while the instance starts, when the CPU is boosted,
# instead of during the first ticket.
PDF_FUNCTIONS = ("send_ticket", "send_omaggio_emails", "on_participant_created", "process_send_location_job")
_selected = [module for module, names in EXPORTS.items() if _target in names] or list(EXPORTS)

for _module in _selected:
    _loaded = importlib.import_module(_module)
    for _name in EXPORTS[_module]:
        globals()[_name] = getattr(_loaded, _name)

if _target in PDF_FUNCTIONS:
    from utils.pdf_template import preload_pdf_libraries
    preload_pdf_libraries()
