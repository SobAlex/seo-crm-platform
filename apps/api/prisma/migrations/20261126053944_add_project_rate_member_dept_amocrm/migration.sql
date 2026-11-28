-- AlterEnum
ALTER TYPE "IntegrationService" ADD VALUE 'AMOCRM';

-- AlterTable
ALTER TABLE "CompanyMember" ADD COLUMN     "department" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "hourlyRate" DECIMAL(10,2);
