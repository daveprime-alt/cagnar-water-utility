CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK', 'MPESA');
CREATE TYPE "MPesaReconciliationStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED', 'RELEASED', 'CONFIRMED');

CREATE TABLE "CustomerAccountLedger" (
    "customerId" TEXT NOT NULL,
    "creditCents" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerAccountLedger_pkey" PRIMARY KEY ("customerId")
);

CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "providerReceiptCode" TEXT,
    "activeReceiptCode" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "idempotencyPayloadHash" TEXT,
    "recordedById" TEXT,
    "creditCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaymentAllocation" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaymentReversal" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "reversedById" TEXT NOT NULL,
    "reversedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentReversal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreditApplication" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    CONSTRAINT "CreditApplication_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LedgerDeficit" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "originPaymentId" TEXT,
    "reversalId" TEXT,
    "originInvoiceId" TEXT,
    "amountCents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LedgerDeficit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LedgerDeficitApplication" (
    "id" TEXT NOT NULL,
    "deficitId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LedgerDeficitApplication_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "MPesaTransaction"
ADD COLUMN "reconciliationStatus" "MPesaReconciliationStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN "releasedAt" TIMESTAMP(3),
ADD COLUMN "releasedById" TEXT,
ADD COLUMN "releaseReason" TEXT,
ADD COLUMN "paymentId" TEXT;

ALTER TABLE "CustomerAccountLedger"
ADD CONSTRAINT "CustomerAccountLedger_customerId_fkey"
FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Payment"
ADD CONSTRAINT "Payment_invoiceId_fkey"
FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "Payment_recordedById_fkey"
FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PaymentAllocation"
ADD CONSTRAINT "PaymentAllocation_paymentId_fkey"
FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "PaymentAllocation_invoiceId_fkey"
FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentReversal"
ADD CONSTRAINT "PaymentReversal_paymentId_fkey"
FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "PaymentReversal_reversedById_fkey"
FOREIGN KEY ("reversedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CreditApplication"
ADD CONSTRAINT "CreditApplication_paymentId_fkey"
FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "CreditApplication_invoiceId_fkey"
FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LedgerDeficit"
ADD CONSTRAINT "LedgerDeficit_customerId_fkey"
FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "LedgerDeficit_reversalId_fkey"
FOREIGN KEY ("reversalId") REFERENCES "PaymentReversal"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "LedgerDeficit_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LedgerDeficitApplication"
ADD CONSTRAINT "LedgerDeficitApplication_deficitId_fkey"
FOREIGN KEY ("deficitId") REFERENCES "LedgerDeficit"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "LedgerDeficitApplication_invoiceId_fkey"
FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MPesaTransaction"
ADD CONSTRAINT "MPesaTransaction_releasedById_fkey"
FOREIGN KEY ("releasedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "MPesaTransaction_paymentId_fkey"
FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");
CREATE UNIQUE INDEX "Payment_activeReceiptCode_key" ON "Payment"("activeReceiptCode");
CREATE UNIQUE INDEX "PaymentAllocation_paymentId_invoiceId_key" ON "PaymentAllocation"("paymentId", "invoiceId");
CREATE UNIQUE INDEX "PaymentReversal_paymentId_key" ON "PaymentReversal"("paymentId");
CREATE UNIQUE INDEX "CreditApplication_paymentId_invoiceId_key" ON "CreditApplication"("paymentId", "invoiceId");
CREATE UNIQUE INDEX "LedgerDeficit_reversalId_key" ON "LedgerDeficit"("reversalId");
CREATE UNIQUE INDEX "LedgerDeficitApplication_deficitId_invoiceId_key" ON "LedgerDeficitApplication"("deficitId", "invoiceId");
CREATE UNIQUE INDEX "MPesaTransaction_paymentId_key" ON "MPesaTransaction"("paymentId");
CREATE INDEX "PaymentAllocation_invoiceId_idx" ON "PaymentAllocation"("invoiceId");
CREATE INDEX "CreditApplication_invoiceId_idx" ON "CreditApplication"("invoiceId");
CREATE INDEX "LedgerDeficitApplication_invoiceId_idx" ON "LedgerDeficitApplication"("invoiceId");

INSERT INTO "CustomerAccountLedger" ("customerId", "creditCents", "updatedAt")
SELECT "id", 0, CURRENT_TIMESTAMP
FROM "User"
WHERE "role" = 'CONSUMER';

INSERT INTO "Payment" (
    "id", "invoiceId", "amountCents", "paidAt", "method", "reference",
    "providerReceiptCode", "activeReceiptCode", "idempotencyKey",
    "recordedById", "creditCents"
)
SELECT
    gen_random_uuid()::text,
    t."invoiceId",
    t."amountCents",
    t."createdAt",
    'MPESA',
    t."mpesaReceiptCode",
    t."mpesaReceiptCode",
    t."mpesaReceiptCode",
    'legacy-mpesa:' || t."id",
    NULL,
    0
FROM "MPesaTransaction" t
WHERE t."mpesaReceiptCode" IS NOT NULL;

INSERT INTO "PaymentAllocation" ("id", "paymentId", "invoiceId", "amountCents")
SELECT gen_random_uuid()::text, p."id", p."invoiceId", p."amountCents"
FROM "Payment" p
WHERE p."idempotencyKey" LIKE 'legacy-mpesa:%';

UPDATE "MPesaTransaction" t
SET
    "reconciliationStatus" = 'SUCCESS',
    "paymentId" = p."id"
FROM "Payment" p
WHERE p."idempotencyKey" = 'legacy-mpesa:' || t."id"
  AND t."mpesaReceiptCode" IS NOT NULL;

UPDATE "MPesaTransaction"
SET "reconciliationStatus" = 'FAILED'
WHERE "mpesaReceiptCode" IS NULL
  AND "failureReason" IS NOT NULL;
