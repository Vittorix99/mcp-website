"""The PDF libraries are imported on first use, so a broken installation no longer stops startup: render for real."""
from pathlib import Path

from utils import pdf_template

LOGO = next((Path(pdf_template.__file__).resolve().parents[1] / "assets").rglob("*.png"))


def test_html_rendering_produces_a_pdf():
    buffer = pdf_template.BytesIO()
    pdf_template._html_to_pdf("<html><body><h1>Tessera</h1></body></html>", buffer)
    assert buffer.getvalue().startswith(b"%PDF")


def test_reportlab_ticket_produces_a_pdf(monkeypatch):
    monkeypatch.setattr(pdf_template, "download_image_from_firebase", lambda path: str(LOGO))
    ticket = dict(name="Mario", surname="Prova", email="scenario@example.com", ticket_id="T-1")
    event = dict(title="Evento inventato", date="01-01-2027", start_time="22:00", location="Palermo", price=10)
    assert pdf_template.generate_ticket_pdf_reportlab(ticket, event, "logo.png").getvalue().startswith(b"%PDF")
