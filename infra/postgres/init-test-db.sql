-- Runs once, on the first start of an empty data volume.
-- A separate database for integration tests so they never touch the dev data.
CREATE DATABASE rapiddispatch_test OWNER rd;
