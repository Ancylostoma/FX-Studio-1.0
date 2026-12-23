-- AlterTable
ALTER TABLE "Mission" ADD COLUMN     "conversationId" TEXT,
ADD COLUMN     "photos" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "words" TEXT;

-- AlterTable
ALTER TABLE "Publication" ADD COLUMN     "missionId" TEXT,
ADD COLUMN     "stepId" TEXT;

-- CreateIndex
CREATE INDEX "Publication_stepId_idx" ON "Publication"("stepId");
