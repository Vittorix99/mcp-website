import re
from pathlib import Path

RULES = (Path(__file__).resolve().parents[2] / "storage.rules").read_text(encoding="utf-8")


def test_membership_cards_are_readable_only_by_admins():
    # Card files carry a person's name and code: signing in must not be enough to read them.
    block = re.search(r"match /memberships/cards/\{filePath=\*\*\} \{(.*?)\n    \}", RULES, re.S).group(1)
    reads = re.findall(r"allow (?:read|get|list)[^:]*:\s*if ([^;]+);", block)
    assert reads == ["request.auth != null && request.auth.token.admin == true"]
