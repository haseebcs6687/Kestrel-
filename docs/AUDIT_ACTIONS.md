# Kestrel Audit Action Catalog

All audit events are persisted via `audit_service.record(...)` (`app/modules/audit/service.py`) into `audit_logs` within the caller's database transaction (or committed immediately on security reuse detection). Recursive forbidden-key validation rejects any `details` key containing `password`, `token`, `secret`, `cookie`, `authorization`, or `hash`.

Derived from `git grep -n -B2 -A8 "audit_service.record\|record(" -- backend/app`.

| Action | Actor Type | Target Type | `details` Keys | Emitted By |
|---|---|---|---|---|
| `auth.register` | `user` | `user` | `workspace_slug`, `role` | `backend/app/modules/auth/service.py` |
| `auth.login` | `user` | `user` | `—` (actor user id suffices) | `backend/app/modules/auth/service.py` |
| `auth.password_change` | `user` | `user` | `sessions_revoked` | `backend/app/modules/auth/service.py` |
| `auth.refresh_reuse_detected` | `user` | `session` | `family_id`, `reason` | `backend/app/modules/auth/sessions.py` |
| `auth.logout` | `user` | `session` | `family_id` | `backend/app/modules/auth/sessions.py` |
| `user.create` | `user` | `user` | `role` | `backend/app/modules/users/service.py` |
| `user.update` | `user` | `user` | `changes` | `backend/app/modules/users/service.py` |
| `user.password_reset` | `user` | `user` | `sessions_revoked` | `backend/app/modules/users/service.py` |
| `api_key.create` | `user` | `api_key` | `name`, `key_prefix` | `backend/app/modules/api_keys/service.py` |
| `api_key.revoke` | `user` | `api_key` | `name`, `key_prefix` | `backend/app/modules/api_keys/service.py` |
| `pricing.model_created` | `user` | `model_price` | `provider`, `model`, `effective_from`, `input_per_1m_usd`, `output_per_1m_usd`, `source_url` | `backend/app/modules/pricing/service.py` |
| `pricing.backfill` | `user` | `usage_events` | `updated`, `skipped`, `more_available`, `provider`, `model`, `from_date`, `to_date` | `backend/app/modules/pricing/service.py` |
| `provider.create` | `user` | `provider_connection` | `name`, `provider_type`, `has_api_key`, `is_enabled` | `backend/app/modules/providers/service.py` |
| `provider.update` | `user` | `provider_connection` | `updated_fields`, `has_api_key`, `is_enabled` | `backend/app/modules/providers/service.py` |
| `provider.delete` | `user` | `provider_connection` | `name`, `provider_type` | `backend/app/modules/providers/service.py` |
| `provider.check` | `user` | `provider_connection` | `name`, `provider_type`, `status`, `latency_ms`, `error_type` | `backend/app/modules/providers/service.py` |
| `alert_rule.create` | `user` | `alert_rule` | `metric`, `comparator`, `severity`, `window_minutes` | `backend/app/modules/alerts/service.py` |
| `alert_rule.update` | `user` | `alert_rule` | `updated_fields` | `backend/app/modules/alerts/service.py` |
| `alert_rule.delete` | `user` | `alert_rule` | `metric` | `backend/app/modules/alerts/service.py` |
| `alert.acknowledge` | `user` | `alert` | `rule_id`, `status` | `backend/app/modules/alerts/service.py` |
| `alert.evaluate` | `user` | `workspace` | `evaluated_rules`, `fired`, `kept_firing`, `resolved` | `backend/app/modules/alerts/service.py` |
| `demo.seed` | `system` | `workspace` | `workspace_slug`, `seed`, `days`, `events_per_day`, `inserted_prices`, `inserted_events`, `reset_performed` | `backend/app/cli/seed_demo.py` |
