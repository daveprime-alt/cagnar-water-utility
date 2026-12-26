import assert from 'node:assert/strict'
import test from 'node:test'
import { latestNonCancelledInvoiceIds } from '../src/utils/invoices.js'

test('finds the latest non-cancelled invoice independently for each customer', () => {
  const invoices = [
    { id: 'customer-a-old', status: 'UNPAID', createdAt: '2026-01-01T00:00:00.000Z', reading: { customer: { id: 'customer-a' } } },
    { id: 'customer-b-latest', status: 'PENDING_PAYMENT', createdAt: '2026-03-01T00:00:00.000Z', reading: { customerId: 'customer-b' } },
    { id: 'customer-a-cancelled', status: 'CANCELLED', createdAt: '2026-04-01T00:00:00.000Z', reading: { customerId: 'customer-a' } },
    { id: 'customer-a-latest', status: 'UNPAID', createdAt: '2026-02-01T00:00:00.000Z', reading: { customerId: 'customer-a' } },
  ]

  assert.deepEqual([...latestNonCancelledInvoiceIds(invoices)].sort(), ['customer-a-latest', 'customer-b-latest'])
})
