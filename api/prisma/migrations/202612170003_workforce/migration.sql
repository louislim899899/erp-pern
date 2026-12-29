CREATE TABLE "Department" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE
);
CREATE TABLE "Employee" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "email" TEXT,
  "title" TEXT,
  "departmentId" TEXT NOT NULL REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "active" BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX "Employee_departmentId_idx" ON "Employee"("departmentId");
CREATE TABLE "Attendance" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "date" DATE NOT NULL,
  "status" TEXT NOT NULL,
  "hours" DECIMAL(5,2),
  "note" TEXT,
  CONSTRAINT "Attendance_employeeId_date_key" UNIQUE ("employeeId", "date"),
  CONSTRAINT "Attendance_hours_range" CHECK ("hours" BETWEEN 0 AND 24)
);
CREATE TABLE "LeaveRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "startDate" DATE NOT NULL,
  "endDate" DATE NOT NULL,
  "category" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'Pending',
  "note" TEXT,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "LeaveRequest_date_range" CHECK ("startDate" <= "endDate")
);
CREATE INDEX "LeaveRequest_employeeId_startDate_endDate_idx" ON "LeaveRequest"("employeeId", "startDate", "endDate");
CREATE TABLE "PayRecord" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "employeeId" TEXT NOT NULL REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "period" DATE NOT NULL,
  "gross" DECIMAL(20,2) NOT NULL,
  "deductions" DECIMAL(20,2) NOT NULL,
  "net" DECIMAL(20,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'Draft',
  "note" TEXT,
  "finalizedAt" TIMESTAMP(3),
  CONSTRAINT "PayRecord_employeeId_period_key" UNIQUE ("employeeId", "period"),
  CONSTRAINT "PayRecord_valid_amounts" CHECK ("gross" >= 0 AND "deductions" >= 0 AND "net" = "gross" - "deductions" AND "net" >= 0)
);
