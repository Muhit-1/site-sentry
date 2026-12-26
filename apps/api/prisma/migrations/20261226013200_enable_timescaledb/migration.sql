-- TimescaleDB powers the time-series tables (check_results, agent_metrics) added in later migrations.
CREATE EXTENSION IF NOT EXISTS timescaledb;
