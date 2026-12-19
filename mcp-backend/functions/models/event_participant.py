from dataclasses import dataclass, field
from typing import Any, Optional

from .base import FirestoreModel
from .enums import PaymentMethod


@dataclass
class EventParticipant(FirestoreModel):
    """Represents a participant within ``participants/{eventId}/participants_event``."""

    event_id: str = field(default="", metadata={"firestore_name": "event_id"})
    name: str = ""
    surname: str = ""
    email: str = ""
    phone: str = ""
    birthdate: Optional[str] = None
    membership_id: Optional[str] = field(default=None, metadata={"firestore_name": "membershipId"})
    membership_included: bool = field(default=False, metadata={"firestore_name": "membership_included"})
    entered: bool = False
    entered_at: Optional[Any] = field(default=None, metadata={"firestore_name": "entered_at"})
    ticket_pdf_url: Optional[str] = None
    ticket_sent: bool = False
    send_ticket_on_create: bool = field(default=True, metadata={"firestore_name": "send_ticket_on_create"})
    location_sent: bool = False
    location_sent_at: Optional[Any] = None
    location_job_id: Optional[str] = None
    omaggio_email_sent: bool = field(default=False, metadata={"firestore_name": "omaggio_email_sent"})
    omaggio_email_sent_at: Optional[Any] = field(default=None, metadata={"firestore_name": "omaggio_email_sent_at"})
    # Last delivery attempt (domain/delivery_rules.py); the repository never writes these from the model on update.
    ticket_delivery_started: Optional[bool] = None
    ticket_delivery_status: Optional[str] = None
    ticket_delivery_at: Optional[Any] = None
    omaggio_delivery_status: Optional[str] = None
    omaggio_delivery_at: Optional[Any] = None
    gender: Optional[str] = None
    gender_probability: Optional[float] = None
    newsletter_consent: bool = field(default=False, metadata={"firestore_name": "newsletterConsent"})
    price: Optional[float] = None
    payment_method: PaymentMethod = field(
        default=PaymentMethod.WEBSITE,
        metadata={"firestore_name": "payment_method", "enum": PaymentMethod},
    )
    checkout_index: Optional[int] = field(default=None, metadata={"firestore_name": "checkoutIndex"})
    purchase_id: Optional[str] = field(default=None, metadata={"firestore_name": "purchase_id"})
    discount_code_id: Optional[str] = field(default=None, metadata={"firestore_name": "discountCodeId"})
    discount_code: Optional[str] = field(default=None, metadata={"firestore_name": "discountCode"})
    price_original: Optional[float] = field(default=None, metadata={"firestore_name": "priceOriginal"})
    riduzione: bool = field(default=False, metadata={"firestore_name": "riduzione"})
    created_at: Optional[Any] = field(default=None, metadata={"firestore_name": "createdAt"})
