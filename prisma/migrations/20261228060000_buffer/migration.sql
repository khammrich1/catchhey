-- AlterTable
ALTER TABLE "BrandPlatform" ADD COLUMN     "bufferChannelId" TEXT,
ADD COLUMN     "bufferOrganizationId" TEXT,
ADD COLUMN     "tiktokPromotional" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "youtubeCategoryId" TEXT NOT NULL DEFAULT '22';

-- AlterTable
ALTER TABLE "PostTarget" ADD COLUMN     "approvedInPractice" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE UNIQUE INDEX "BrandPlatform_bufferChannelId_key" ON "BrandPlatform"("bufferChannelId");

