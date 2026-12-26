-- AlterTable
ALTER TABLE "Person" ADD COLUMN     "occupation" TEXT,
ADD COLUMN     "residence" TEXT;

-- CreateTable
CREATE TABLE "EmergencyContact" (
    "userId" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "note" TEXT,
    "consentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmergencyContact_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "EmergencyUnlock" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "viewedAt" TIMESTAMP(3),

    CONSTRAINT "EmergencyUnlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmergencyUnlock_providerId_key" ON "EmergencyUnlock"("providerId");

-- CreateIndex
CREATE INDEX "EmergencyUnlock_buyerId_personId_idx" ON "EmergencyUnlock"("buyerId", "personId");

-- CreateIndex
CREATE INDEX "EmergencyUnlock_ownerId_idx" ON "EmergencyUnlock"("ownerId");

-- CreateIndex
CREATE INDEX "EmergencyUnlock_status_idx" ON "EmergencyUnlock"("status");

-- AddForeignKey
ALTER TABLE "EmergencyContact" ADD CONSTRAINT "EmergencyContact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyUnlock" ADD CONSTRAINT "EmergencyUnlock_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyUnlock" ADD CONSTRAINT "EmergencyUnlock_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyUnlock" ADD CONSTRAINT "EmergencyUnlock_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
