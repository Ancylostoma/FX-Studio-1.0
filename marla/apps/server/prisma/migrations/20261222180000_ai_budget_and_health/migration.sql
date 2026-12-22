-- CreateTable
CREATE TABLE "AiBudget" (
    "userId" TEXT NOT NULL,
    "monthlyMicros" INTEGER NOT NULL DEFAULT 10000000,
    "warnMicros" INTEGER NOT NULL DEFAULT 7000000,
    "criticalMicros" INTEGER NOT NULL DEFAULT 9000000,
    "stopMicros" INTEGER NOT NULL DEFAULT 9500000,
    "strategy" TEXT NOT NULL DEFAULT 'balanced',
    "blockedReason" TEXT,
    "blockedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiBudget_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AiUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "connector" TEXT,
    "runId" TEXT,
    "scheduleId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'reserved',
    "reservedMicros" INTEGER NOT NULL DEFAULT 0,
    "costMicros" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheReadTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheWriteTokens" INTEGER NOT NULL DEFAULT 0,
    "priceVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemMetric" (
    "id" SERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cpuPercent" INTEGER NOT NULL,
    "memoryUsedMb" INTEGER NOT NULL,
    "memoryTotalMb" INTEGER NOT NULL,
    "diskPercent" INTEGER NOT NULL,
    "dbConnections" INTEGER NOT NULL,

    CONSTRAINT "SystemMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemStatus" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemStatus_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "AiUsage_userId_month_idx" ON "AiUsage"("userId", "month");

-- CreateIndex
CREATE INDEX "AiUsage_status_createdAt_idx" ON "AiUsage"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SystemMetric_at_idx" ON "SystemMetric"("at");

-- AddForeignKey
ALTER TABLE "AiBudget" ADD CONSTRAINT "AiBudget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsage" ADD CONSTRAINT "AiUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AlterTable
ALTER TABLE "FacebookGroup" ADD COLUMN     "membership" TEXT NOT NULL DEFAULT 'member';

-- People who already use Claude keep the model they chose. New ones start with automatic routing.
INSERT INTO "AiBudget" ("userId", "strategy")
SELECT DISTINCT "userId", 'fixed' FROM "AiProviderConfig" WHERE "kind" = 'anthropic';
