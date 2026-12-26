-- CreateEnum
CREATE TYPE "NoticeKind" AS ENUM ('INVESTIGATING', 'IDENTIFIED', 'MONITORING', 'RESOLVED', 'MAINTENANCE');

-- CreateTable
CREATE TABLE "status_pages" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "workspace_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "status_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "status_page_monitors" (
    "status_page_id" UUID NOT NULL,
    "monitor_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "display_name" TEXT,

    CONSTRAINT "status_page_monitors_pkey" PRIMARY KEY ("status_page_id","monitor_id")
);

-- CreateTable
CREATE TABLE "status_notices" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "status_page_id" UUID NOT NULL,
    "kind" "NoticeKind" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "status_notices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "status_pages_slug_key" ON "status_pages"("slug");

-- CreateIndex
CREATE INDEX "status_pages_workspace_id_idx" ON "status_pages"("workspace_id");

-- CreateIndex
CREATE INDEX "status_page_monitors_monitor_id_idx" ON "status_page_monitors"("monitor_id");

-- CreateIndex
CREATE INDEX "status_notices_status_page_id_created_at_idx" ON "status_notices"("status_page_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "status_pages" ADD CONSTRAINT "status_pages_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_page_monitors" ADD CONSTRAINT "status_page_monitors_status_page_id_fkey" FOREIGN KEY ("status_page_id") REFERENCES "status_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_page_monitors" ADD CONSTRAINT "status_page_monitors_monitor_id_fkey" FOREIGN KEY ("monitor_id") REFERENCES "monitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_notices" ADD CONSTRAINT "status_notices_status_page_id_fkey" FOREIGN KEY ("status_page_id") REFERENCES "status_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Daily totals per monitor, kept by TimescaleDB as a continuous aggregate. Raw checks are deleted
-- after 30 days, but these daily rows stay, so public status pages can show 90 days of history.
CREATE MATERIALIZED VIEW check_daily
WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
SELECT monitor_id,
       time_bucket(INTERVAL '1 day', time) AS day,
       count(*)::int                       AS total,
       (count(*) FILTER (WHERE ok))::int   AS ok
  FROM check_results
 GROUP BY monitor_id, time_bucket(INTERVAL '1 day', time)
WITH NO DATA;

-- Refresh the last three days every hour. Older days are final and are never recomputed, so the
-- 30-day retention on check_results does not erase them.
SELECT add_continuous_aggregate_policy('check_daily',
  start_offset => INTERVAL '3 days',
  end_offset => INTERVAL '1 hour',
  schedule_interval => INTERVAL '1 hour');
