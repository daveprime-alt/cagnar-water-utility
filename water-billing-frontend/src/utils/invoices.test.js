import assert from 'node:assert/strict'
import test from 'node:test'
import { formatKes } from '../services/api.js'
import { invoiceUsageLabel, isInvoiceOverdue, latestReceivableBalance, summarizeInvoices } from './invoices.js'

test('invoice usage label displays the consumption returned with an invoice', () => {
  assert.equal(invoiceUsageLabel(1250), '1,250 units')
  assert.equal(invoiceUsageLabel(null), '—')
  assert.equal(invoiceUsageLabel(undefined), '—')
})

test('currency amounts use the KSh label and keep two decimal places', () => {
  assert.equal(formatKes(123450), 'KSh 1,234.50')
  assert.equal(formatKes(null), '—')
})

test('invoice summary derives counts and balance only from the provided invoice list', () => {
  const summary = summarizeInvoices([
    { status: 'UNPAID', closingReceivableCents: 12500 },
    { status: 'PENDING_PAYMENT', closingReceivableCents: 5000 },
    { status: 'ADMIN_HOLD', closingReceivableCents: 9000 },
    { status: 'PAID', closingReceivableCents: 0 },
    { status: 'CANCELLED', closingReceivableCents: 3000 },
  ])

  assert.deepEqual(summary, {
    invoiceCount: 5,
    openCount: 3,
    attentionCount: 2,
    outstandingBalanceCents: 17500,
    pendingCount: 1,
    adminHoldCount: 1,
    paidCount: 1,
  })
})

test('invoice summary supports an empty authorized invoice list', () => {
  assert.deepEqual(summarizeInvoices([]), {
    invoiceCount: 0,
    openCount: 0,
    attentionCount: 0,
    outstandingBalanceCents: 0,
    pendingCount: 0,
    adminHoldCount: 0,
    paidCount: 0,
  })
})

test('consumer balance uses the latest cumulative receivable instead of adding carried balances', () => {
  const invoices = [
    { billingMonth: '2026-02', closingReceivableCents: 21000 },
    { billingMonth: '2026-01', closingReceivableCents: 12500 },
  ]

  assert.equal(latestReceivableBalance(invoices), 21000)
  assert.equal(latestReceivableBalance([
    { billingMonth: '2026-03', closingReceivableCents: 8000 },
    ...invoices,
  ]), 8000)
  assert.equal(latestReceivableBalance([]), 0)
})

test('overdue status uses the Nairobi calendar date and only marks unpaid balances', () => {
  const now = new Date('2026-06-12T18:30:00.000Z')

  assert.equal(isInvoiceOverdue({ status: 'UNPAID', dueDate: '2026-06-12', balanceCents: 100 }, now), false)
  assert.equal(isInvoiceOverdue({ status: 'PENDING_PAYMENT', dueDate: '2026-06-11', balanceCents: 100 }, now), true)
  assert.equal(isInvoiceOverdue({ status: 'PAID', dueDate: '2026-06-01', balanceCents: 0 }, now), false)
  assert.equal(isInvoiceOverdue({ status: 'UNPAID', dueDate: '2026-06-01', balanceCents: 0 }, now), false)
})
