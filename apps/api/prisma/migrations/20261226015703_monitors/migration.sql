-- CreateEnum
CREATE TYPE "MonitorState" AS ENUM ('UP', 'SUSPECT', 'DOWN', 'RECOVERING', 'PAUSED', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "HttpMethod" AS ENUM ('GET', 'HEAD');

-- CreateTable
CREATE TABLE "monitors" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "workspace_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "method" "HttpMethod" NOT NULL DEFAULT 'GET',
    "interval_sec" INTEGER NOT NULL DEFAULT 60,
    "timeout_ms" INTEGER NOT NULL DEFAULT 10000,
    "expected_status" INTEGER,
    "keyword" TEXT,
    "state" "MonitorState" NOT NULL DEFAULT 'UP',
    "fail_count" INTEGER NOT NULL DEFAULT 0,
    "success_count" INTEGER NOT NULL DEFAULT 0,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "last_checked_at" TIMESTAMPTZ(3),
    "last_latency_ms" INTEGER,
    "last_status_code" INTEGER,
    "last_error" TEXT,
    "state_changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "monitors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "check_results" (
    "time" TIMESTAMPTZ(3) NOT NULL,
    "monitor_id" UUID NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "status_code" INTEGER,
    "latency_ms" INTEGER,
    "dns_ms" INTEGER,
    "connect_ms" INTEGER,
    "tls_ms" INTEGER,
    "error" TEXT,

    CONSTRAINT "check_results_pkey" PRIMARY KEY ("monitor_id","time")
);

-- CreateIndex
CREATE INDEX "monitors_workspace_id_idx" ON "monitors"("workspace_id");

-- AddForeignKey
ALTER TABLE "monitors" ADD CONSTRAINT "monitors_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "check_results" ADD CONSTRAINT "check_results_monitor_id_fkey" FOREIGN KEY ("monitor_id") REFERENCES "monitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Time-series storage: check_results becomes a TimescaleDB hypertable partitioned by time.
-- The primary key (monitor_id, time) already contains the partition column, as Timescale requires.
SELECT create_hypertable('check_results', by_range('time'));

-- Raw results are kept for 30 days. Older chunks are dropped automatically.
SELECT add_retention_policy('check_results', INTERVAL '30 days');

-- Recent-results queries for a dashboard read one monitor's newest rows.
CREATE INDEX "check_results_monitor_id_time_desc_idx" ON "check_results"("monitor_id", "time" DESC);
