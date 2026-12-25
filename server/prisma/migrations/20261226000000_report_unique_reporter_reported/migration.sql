-- One reporter counts once per reported user: repeated reports from the
-- same person must not be able to trigger the automatic ban alone.
-- Drop later duplicates first (keep the earliest), then recompute counts
-- from distinct reporters, then add the unique index.
DELETE FROM "Report" r
USING "Report" earlier
WHERE r."reporterId" = earlier."reporterId"
  AND r."reportedId" = earlier."reportedId"
  AND (r."createdAt" > earlier."createdAt"
       OR (r."createdAt" = earlier."createdAt" AND r."id" > earlier."id"));

UPDATE "User" u
SET "reportCount" = (
  SELECT COUNT(DISTINCT r."reporterId") FROM "Report" r WHERE r."reportedId" = u."id"
);

CREATE UNIQUE INDEX "Report_reporterId_reportedId_key"
  ON "Report"("reporterId", "reportedId");
