# Staging trigger review — bounded task definition

- Model gpt-6.1-sol, reasoning high, fresh context, read-only.
- Review integrated PR74 relative to production main e742de8 and original head4995a79.
- Trace actual dryrun side effects, exact source/live identity, planned IAM limits, activation/removal order,
  selectors/inventory, production unchanged, routing/SSR512 verification and migration/rollback boundaries.
- Run focused activation/release/CLI tests with Node22. No cloud, credentials, writes, commits or extra agents.
- Report findings with severity/file/line/concrete scenario; distinguish unverified live prerequisites.
- Coordinator owns acceptance and MODEL_USAGE_LOG. Review does not authorize activation or merge main.
