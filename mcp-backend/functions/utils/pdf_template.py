import logging
import os
import threading
from pathlib import Path

import tempfile
from config.firebase_config import bucket
from io import BytesIO
from models import EventPurchaseAccessType
from utils.events_utils import map_purchase_mode
from dto.templates import TicketPdfPayload
from services.templates import render_template

logger = logging.getLogger("pdf_template")

_ASSETS_DIR = Path(__file__).resolve().parents[1] / "assets"


def _resolve_local_asset(image_path):
    if not image_path:
        return None
    if os.path.isabs(image_path) and os.path.exists(image_path):
        return image_path
    candidate = _ASSETS_DIR / image_path
    if candidate.exists():
        return str(candidate)
    candidate = _ASSETS_DIR / os.path.basename(image_path)
    if candidate.exists():
        return str(candidate)
    return None



# One Pango font map for every document of this instance; it must not be used by two renders at once.
_render_lock = threading.Lock()
_font_configuration = None


def _html_to_pdf(html, buffer):
    # Imported on first use: the PDF libraries are slow to load and most functions never render a document.
    global _font_configuration
    from weasyprint import HTML
    from weasyprint.text.fonts import FontConfiguration

    with _render_lock:
        if _font_configuration is None:
            _font_configuration = FontConfiguration()
        HTML(string=html, base_url=".").write_pdf(buffer, font_config=_font_configuration)


def preload_pdf_libraries():
    """Pay the first use of the PDF libraries now. A failure only postpones it to the first document."""
    try:
        import reportlab.platypus  # noqa: F401

        _html_to_pdf("<p>MCP</p>", BytesIO())
    except Exception as exc:
        logger.warning("PDF libraries not preloaded: %s", exc)


def _time_range(event_data):
    return " - ".join(filter(None, (event_data.get("startTime"), event_data.get("endTime"))))


def generate_ticket_pdf(ticket_data, event_data, logo_path):
    purchase_mode = map_purchase_mode(event_data.get("purchaseMode") or event_data.get("type"))

    if purchase_mode in (
        EventPurchaseAccessType.ONLY_MEMBERS,
        EventPurchaseAccessType.ONLY_ALREADY_REGISTERED_MEMBERS,
    ):
        local_logo_path = download_image_from_firebase(logo_path)
        html = generate_member_ticket_pdf_html(ticket_data, event_data, local_logo_path)
        buffer = BytesIO()
        _html_to_pdf(html, buffer)
        buffer.seek(0)
        return buffer

    buffer = generate_ticket_pdf_reportlab(ticket_data=ticket_data, event_data=event_data, logo_path=logo_path)
    return buffer 


def generate_member_ticket_pdf_html(ticket_data, event_data, logo_url):
    first_name = ticket_data.get("name", "")
    last_name = ticket_data.get("surname", "")
    full_name = f"{first_name} {last_name}".strip()
    membership_id = ticket_data.get("membershipId") or None
    date = event_data.get("date")
    time = _time_range(event_data)
    location = event_data.get("location")
    title = event_data.get("title", "Event Title")
    payload = TicketPdfPayload(
        logo_url=logo_url,
        title=title,
        full_name=full_name,
        membership_id=membership_id,
        date=date or "",
        time=time,
        location=location or "",
    )
    return render_template("pdf/member_ticket.html", payload)

def download_image_from_firebase(image_path):
    local_asset = _resolve_local_asset(image_path)
    if local_asset:
        return local_asset

    blob = bucket.blob(image_path)
    
    _, temp_local_filename = tempfile.mkstemp()
    blob.download_to_filename(temp_local_filename)
    
    return temp_local_filename



def generate_ticket_pdf_reportlab(ticket_data, event_data, logo_path):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.units import inch
    from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, 
                            rightMargin=72, leftMargin=72, 
                            topMargin=72, bottomMargin=18)
    elements = []

    # Download and add logo
    local_logo_path = download_image_from_firebase(logo_path)
    logo = Image(local_logo_path, width=2*inch, height=1*inch)
    elements.append(logo)
    elements.append(Spacer(1, 12))
    # Styles
    styles = getSampleStyleSheet()
    title_style = styles['Heading1']
    title_style.alignment = 1  # Center alignment

    # Title
    elements.append(Paragraph(f"Ticket for {event_data.get('title')}", title_style))

    # Ticket data
    price = ticket_data.get("price")
    data = [
        ["Event Details", ""],
        ["Date", event_data.get("date") or ""],
        ["Time", _time_range(event_data)],
        ["Location", event_data.get("location") or ""],
        ["", ""],
        ["Ticket Details", ""],
        ["Name", " ".join(filter(None, (ticket_data.get("name"), ticket_data.get("surname"))))],
        *([["Price", f"{price:.2f} EUR"]] if isinstance(price, (int, float)) else []),
    ]

    table = Table(data, colWidths=[200, 300])
    table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (0, -1), colors.lightgrey),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.black),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 12),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 12),
        ('BACKGROUND', (0, 5), (-1, 5), colors.lightgrey),
    ]))

    elements.append(table)

    # Build PDF
    doc.build(elements)
    buffer.seek(0)
    return buffer
