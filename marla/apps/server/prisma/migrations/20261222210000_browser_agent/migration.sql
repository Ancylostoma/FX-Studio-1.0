-- AlterTable
ALTER TABLE "ActivityEvent" ADD COLUMN     "missionId" TEXT;

-- AlterTable
ALTER TABLE "AiUsage" ADD COLUMN     "missionId" TEXT;

-- AlterTable
ALTER TABLE "Approval" ADD COLUMN     "authorizationId" TEXT,
ADD COLUMN     "missionId" TEXT,
ADD COLUMN     "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "risk" TEXT NOT NULL DEFAULT 'execute',
ADD COLUMN     "stepId" TEXT,
ADD COLUMN     "supported" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "verifiable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "why" TEXT;

-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "deviceId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mutedSuggestions" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "Mission" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "understanding" TEXT,
    "unsupported" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'created',
    "waitReason" TEXT,
    "waitDetail" TEXT,
    "origin" TEXT NOT NULL DEFAULT 'web',
    "scheduleId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "result" TEXT,
    "items" JSONB NOT NULL DEFAULT '[]',
    "next" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT,
    "leaseId" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "nextCheckAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Mission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MissionStep" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "input" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'created',
    "state" JSONB NOT NULL DEFAULT '{}',
    "output" JSONB,
    "verified" BOOLEAN,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "MissionStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrowserDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "origin" TEXT,
    "version" TEXT,
    "refreshHash" TEXT NOT NULL,
    "previousHash" TEXT,
    "rotatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "refreshExpiresAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3),
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "currentSite" TEXT,
    "grantedOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrowserDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PairingCode" (
    "codeHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PairingCode_pkey" PRIMARY KEY ("codeHash")
);

-- CreateTable
CREATE TABLE "RequestNonce" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RequestNonce_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrowserJob" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "site" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "deviceId" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "result" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "BrowserJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SitePermission" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "site" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'read',
    "account" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SitePermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Authorization" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "maxCount" INTEGER NOT NULL,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "perDay" INTEGER NOT NULL,
    "conditions" JSONB NOT NULL DEFAULT '{}',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Authorization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Suggestion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "context" TEXT,
    "benefit" TEXT,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "action" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "postponedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "Suggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Mission_idempotencyKey_key" ON "Mission"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Mission_userId_status_idx" ON "Mission"("userId", "status");

-- CreateIndex
CREATE INDEX "Mission_status_nextCheckAt_idx" ON "Mission"("status", "nextCheckAt");

-- CreateIndex
CREATE UNIQUE INDEX "MissionStep_missionId_position_key" ON "MissionStep"("missionId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "BrowserDevice_refreshHash_key" ON "BrowserDevice"("refreshHash");

-- CreateIndex
CREATE UNIQUE INDEX "BrowserDevice_previousHash_key" ON "BrowserDevice"("previousHash");

-- CreateIndex
CREATE INDEX "BrowserDevice_userId_idx" ON "BrowserDevice"("userId");

-- CreateIndex
CREATE INDEX "RequestNonce_expiresAt_idx" ON "RequestNonce"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "BrowserJob_idempotencyKey_key" ON "BrowserJob"("idempotencyKey");

-- CreateIndex
CREATE INDEX "BrowserJob_userId_status_idx" ON "BrowserJob"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SitePermission_userId_site_key" ON "SitePermission"("userId", "site");

-- CreateIndex
CREATE INDEX "Authorization_userId_action_idx" ON "Authorization"("userId", "action");

-- CreateIndex
CREATE INDEX "Suggestion_userId_status_idx" ON "Suggestion"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Suggestion_userId_dedupeKey_key" ON "Suggestion"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "ActivityEvent_missionId_idx" ON "ActivityEvent"("missionId");

-- CreateIndex
CREATE INDEX "AiUsage_missionId_idx" ON "AiUsage"("missionId");

-- CreateIndex
CREATE INDEX "Approval_missionId_idx" ON "Approval"("missionId");

-- CreateIndex
CREATE INDEX "Approval_authorizationId_createdAt_idx" ON "Approval"("authorizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "Mission" ADD CONSTRAINT "Mission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionStep" ADD CONSTRAINT "MissionStep_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrowserDevice" ADD CONSTRAINT "BrowserDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrowserJob" ADD CONSTRAINT "BrowserJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrowserJob" ADD CONSTRAINT "BrowserJob_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SitePermission" ADD CONSTRAINT "SitePermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Authorization" ADD CONSTRAINT "Authorization_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Suggestion" ADD CONSTRAINT "Suggestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Browser keys used to last a month and never changed. From now on each browser pairs with a one-time
-- code and its keys rotate, so the old ones stop working and the person connects the extension again.
DELETE FROM "Session" WHERE "kind" = 'extension';
