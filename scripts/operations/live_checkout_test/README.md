# Live checkout test (production)

One-off, owner-operated scripts for a real 0.30 EUR purchase on a temporary event. See `docs/operations/RELEASE_FLOW.md`,
section "Prova live di produzione". They use your own Google login (ADC) against `mcp-website-2a1ad`.

- `create_test_event.py` creates ONE public test event (max 1 participant, slug `test-checkout-do-not-buy`). Refuses to run if one exists.
- `cleanup_test_event.py <event id>` lists every document of the test event (dry run). `--apply --confirm-id <event id>` writes a private backup file in your home folder, then deletes exactly those documents. It refuses any event that is not the test event.
