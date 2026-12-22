import pytest
from pydantic import ValidationError

from dto.membership_api import MergeMembershipsRequestDTO


def test_choices_default_to_empty():
    assert MergeMembershipsRequestDTO(source_id="a", target_id="b").choices == {}


def test_choices_accept_known_fields_and_sides():
    dto = MergeMembershipsRequestDTO(source_id="a", target_id="b", choices={"email": "source", "phone": "target"})
    assert dto.choices == {"email": "source", "phone": "target"}


@pytest.mark.parametrize("choices", [{"uid": "source"}, {"email": "other"}, {"email": "new@example.test"}])
def test_choices_reject_unknown_fields_and_values(choices):
    with pytest.raises(ValidationError):
        MergeMembershipsRequestDTO(source_id="a", target_id="b", choices=choices)
