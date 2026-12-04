-- Repeatable foundation smoke data. Domain seed data belongs to later phases.
INSERT INTO platform_jobs (id, type, payload, deduplication_key)
VALUES ('00000000-0000-4000-8000-000000000001', 'foundation.noop', '{"source":"local-seed"}', 'foundation-seed-v1')
ON CONFLICT (type, deduplication_key) DO NOTHING;
