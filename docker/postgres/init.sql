-- Development only: limited user for the app (no DDL permissions).
-- The password is public on purpose; in production use a secret and manage the role outside the repo.
-- Table permissions (SELECT, INSERT, UPDATE, DELETE) are granted by the migration 001_initial.
CREATE ROLE onepiece_app LOGIN PASSWORD 'onepiece_app';
GRANT CONNECT ON DATABASE onepiece TO onepiece_app;
GRANT USAGE ON SCHEMA public TO onepiece_app;
