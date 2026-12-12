-- Idempotent migration for Holiday table (PostgreSQL)
CREATE TABLE IF NOT EXISTS "Holiday" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'CUSTOM',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "autoShift" BOOLEAN NOT NULL DEFAULT true,
    "systemKey" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Holiday_userId_systemKey_key" ON "Holiday"("userId", "systemKey");
CREATE INDEX IF NOT EXISTS "Holiday_userId_idx" ON "Holiday"("userId");
CREATE INDEX IF NOT EXISTS "Holiday_startDate_endDate_idx" ON "Holiday"("startDate", "endDate");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'Holiday_userId_fkey'
    ) THEN
        ALTER TABLE "Holiday"
        ADD CONSTRAINT "Holiday_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
