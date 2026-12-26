-- A hypertable copies its foreign keys onto every new chunk, which locks the monitors table and can
-- deadlock with monitor updates. check_results is high volume, so it has no foreign key. The service
-- deletes a monitor's results when the monitor is deleted.
ALTER TABLE "check_results" DROP CONSTRAINT "check_results_monitor_id_fkey";
