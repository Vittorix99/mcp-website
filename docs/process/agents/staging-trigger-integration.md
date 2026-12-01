# Staging trigger integration — bounded task definition

- Model: gpt-6.1-sol, reasoning high, fresh context.
- Purpose: integrate PR74 head4995a79 with accepted main e742de8 while retaining release routing,
  SSR512Mi configuration/digest/verification and production behavior.
- Ownership: local integration merge, scripts/deployment code and related Python/Node tests only.
  Coordinator owns plan, operations docs and MODEL_USAGE_LOG; report documentation conflicts to coordinator.
- Boundaries: no cloud commands/mutations, secrets, IAM, trigger activation, main merge, push or PR metadata.
  Do not overwrite preexisting work. Do not edit canonical firebase.json or backend topology files.
- Proof: Node22, focused deployment/activation tests, full scripts/tests and relevant Node configuration suite.
  Any changed behavior needs regression proof; record RED/GREEN when adding a fix.
- Output: bounded diff, exact test evidence, unresolved assumptions and remaining activation prerequisites.
- Acceptance: coordinator inspects diff/proof; final independent Sol high review before integration/activation.
