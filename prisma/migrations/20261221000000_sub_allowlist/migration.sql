-- AlterTable
ALTER TABLE "Sub" ADD COLUMN     "allowlistOnly" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SubAllowlist" (
    "subName" CITEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubAllowlist_pkey" PRIMARY KEY ("subName","userId")
);

-- CreateIndex
CREATE INDEX "SubAllowlist_userId_idx" ON "SubAllowlist"("userId");

-- AddForeignKey
ALTER TABLE "SubAllowlist" ADD CONSTRAINT "SubAllowlist_subName_fkey" FOREIGN KEY ("subName") REFERENCES "Sub"("name") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubAllowlist" ADD CONSTRAINT "SubAllowlist_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
