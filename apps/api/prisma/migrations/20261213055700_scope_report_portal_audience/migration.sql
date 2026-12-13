ALTER TABLE "ReportPublication" ADD COLUMN "audienceClientId" TEXT;
ALTER TABLE "ReportPublication" ADD CONSTRAINT "ReportPublication_audienceClientId_fkey"
  FOREIGN KEY ("audienceClientId") REFERENCES "Client" (id) ON DELETE RESTRICT ON UPDATE CASCADE;
