-- Emergency contacts become free, and the paid extended tree takes their place.
-- Payments have never been switched on, so EmergencyUnlock holds no payments.
-- DropForeignKey
ALTER TABLE "EmergencyUnlock" DROP CONSTRAINT "EmergencyUnlock_buyerId_fkey";

-- DropForeignKey
ALTER TABLE "EmergencyUnlock" DROP CONSTRAINT "EmergencyUnlock_ownerId_fkey";

-- DropForeignKey
ALTER TABLE "EmergencyUnlock" DROP CONSTRAINT "EmergencyUnlock_personId_fkey";

-- AlterTable
ALTER TABLE "Person" ADD COLUMN     "extendedVisible" BOOLEAN NOT NULL DEFAULT false;

-- DropTable
DROP TABLE "EmergencyUnlock";

-- CreateTable
CREATE TABLE "EmergencyLook" (
    "id" TEXT NOT NULL,
    "viewerId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmergencyLook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreePass" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "TreePass_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmergencyLook_viewerId_personId_idx" ON "EmergencyLook"("viewerId", "personId");

-- CreateIndex
CREATE INDEX "EmergencyLook_ownerId_idx" ON "EmergencyLook"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "TreePass_providerId_key" ON "TreePass"("providerId");

-- CreateIndex
CREATE INDEX "TreePass_userId_status_idx" ON "TreePass"("userId", "status");

-- AddForeignKey
ALTER TABLE "EmergencyLook" ADD CONSTRAINT "EmergencyLook_viewerId_fkey" FOREIGN KEY ("viewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyLook" ADD CONSTRAINT "EmergencyLook_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyLook" ADD CONSTRAINT "EmergencyLook_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreePass" ADD CONSTRAINT "TreePass_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

