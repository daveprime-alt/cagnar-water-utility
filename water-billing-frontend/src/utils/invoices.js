const OPEN_INVOICE_STATUSES = new Set(['UNPAID', 'PENDING_PAYMENT', 'ADMIN_HOLD'])
const OUTSTANDING_INVOICE_STATUSES = new Set(['UNPAID', 'PENDING_PAYMENT'])
const OVERDUE_INVOICE_STATUSES = new Set(['UNPAID', 'PENDING_PAYMENT', 'ADMIN_HOLD'])

function nairobiDateKey(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function isInvoiceOverdue(invoice, now = new Date()) {
  if (!invoice || !OVERDUE_INVOICE_STATUSES.has(invoice.status)) return false
  const balance = Number(invoice.balanceCents ?? invoice.closingReceivableCents ?? invoice.currentBillCents)
  if (!Number.isFinite(balance) || balance <= 0) return false
  const dueDate = nairobiDateKey(invoice.dueDate)
  const today = nairobiDateKey(now)
  return dueDate !== null && today !== null && dueDate < today
}

export function invoiceUsageLabel(consumptionUnits) {
  if (consumptionUnits == null || !Number.isFinite(Number(consumptionUnits))) return '—'
  return `${Number(consumptionUnits).toLocaleString('en-KE')} units`
}

export function latestReceivableBalance(invoices) {
  return Number(invoices[0]?.closingReceivableCents) || 0
}

export function latestNonCancelledInvoiceIds(invoices) {
  const latestByCustomer = new Map()
  for (const invoice of invoices) {
    const customerId = invoice.reading?.customer?.id
      || invoice.reading?.customerId
      || invoice.customer?.id
    if (!customerId || invoice.status === 'CANCELLED' || !invoice.id) continue

    const createdAt = Date.parse(invoice.createdAt || '') || 0
    const current = latestByCustomer.get(customerId)
    if (!current || createdAt > current.createdAt
      || (createdAt === current.createdAt && String(invoice.id).localeCompare(String(current.id)) > 0)) {
      latestByCustomer.set(customerId, { id: invoice.id, createdAt })
    }
  }
  return new Set([...latestByCustomer.values()].map((invoice) => invoice.id))
}

export function summarizeInvoices(invoices) {
  return invoices.reduce((summary, invoice) => {
    if (OPEN_INVOICE_STATUSES.has(invoice.status)) summary.openCount += 1
    if (OUTSTANDING_INVOICE_STATUSES.has(invoice.status)) {
      summary.outstandingBalanceCents += Number(invoice.closingReceivableCents) || 0
    }
    if (invoice.status === 'UNPAID' || invoice.status === 'ADMIN_HOLD') summary.attentionCount += 1
    if (invoice.status === 'PENDING_PAYMENT') summary.pendingCount += 1
    if (invoice.status === 'ADMIN_HOLD') summary.adminHoldCount += 1
    if (invoice.status === 'PAID') summary.paidCount += 1
    summary.invoiceCount += 1
    return summary
  }, {
    invoiceCount: 0,
    openCount: 0,
    attentionCount: 0,
    outstandingBalanceCents: 0,
    pendingCount: 0,
    adminHoldCount: 0,
    paidCount: 0,
  })
}
