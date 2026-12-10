from models import DiscountCode, DiscountType


def test_members_only_defaults_false_and_round_trips_through_firestore():
    code = DiscountCode(
        id="disc-1",
        event_id="evt-1",
        code="ANY",
        discount_type=DiscountType.FIXED_PRICE,
        discount_value=10,
        max_uses=5,
    )
    assert code.members_only is False

    payload = code.to_firestore()
    assert payload["membersOnly"] is False

    code.members_only = True
    payload = code.to_firestore()
    assert payload["membersOnly"] is True

    restored = DiscountCode.from_firestore(payload, doc_id="disc-1")
    assert restored.members_only is True
