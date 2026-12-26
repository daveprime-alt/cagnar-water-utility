import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, BookOpenCheck, FileText, Gauge, Plus, RefreshCw, Users, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { api, formatKes, formatMonth, isMpesaEnabled } from '../../services/api.js'
import { useAuthStore } from '../../stores/authStore.js'
import { useReadingsQuery } from '../../hooks/useReadingsQuery.js'
import { readingsForDisplay } from '../../utils/readings.js'
<<<<<<< HEAD
import { invoiceUsageLabel, isInvoiceOverdue, summarizeInvoices } from '../../utils/invoices.js'
import { getMessage } from '../../utils/formatters.js'
=======
import { invoiceUsageLabel, summarizeInvoices } from '../../utils/invoices.js'
import { customerName, getMessage } from '../../utils/formatters.js'
>>>>>>> c45727c (I found a data-shape mismatch: reading rows return a customer.name, while the UI expects firstName; invoice names are nested under reading.customer, but the UI looks at a top-level customer. I’ll align the display with the actual response fields and ensure invoice responses include full name/account details)
import { notifyError } from '../../utils/notifications.js'
import { EmptyState, ErrorState, LoadingState, PageTitle, StatusBadge } from '../ui/index.jsx'
import { PaymentDialog } from '../invoices/PaymentDialog.jsx'

export function Dashboard() {
  const user = useAuthStore((state) => state.user)
  const role = user.role
  const queryClient = useQueryClient()
  const [paymentInvoice, setPaymentInvoice] = useState(null)
  const { data: profile, error: profileError, refetch: refetchProfile } = useQuery({
    queryKey: ['profile'],
    queryFn: api.getProfile,
  })
  const invoicesQuery = useQuery({
    queryKey: ['invoices', role],
    queryFn: role === 'ADMIN' ? api.getInvoices : api.getMyBills,
    enabled: role !== 'READER',
  })
  const readingsQuery = useReadingsQuery(role, user.id)
  const payMutation = useMutation({
    mutationFn: ({ invoiceId, phoneNumber }) => api.payInvoice(invoiceId, { phoneNumber }),
    onSuccess: async (result) => {
      toast.success(`${result?.message || 'Payment prompt sent.'} Your invoice will update after payment is confirmed.`)
      setPaymentInvoice(null)
      await queryClient.invalidateQueries({ queryKey: ['invoices'] })
    },
    onError: (error) => notifyError(getMessage(error)),
  })
  const invoices = Array.isArray(invoicesQuery.data) ? invoicesQuery.data : []
  const readings = readingsForDisplay(readingsQuery.data, role, readingsQuery.isFetching, readingsQuery.isError)
  const latestInvoice = invoices[0] ?? null
  const invoiceSummary = summarizeInvoices(invoices)
  const invoiceAmountDue = latestInvoice?.closingReceivableCents ?? latestInvoice?.currentBillCents
  const consumptionUnits = latestInvoice?.consumptionUnits
  const usageLabel = invoiceUsageLabel(consumptionUnits)
  const hasConsumptionUnits = usageLabel !== '—'
  const collectedAmountCents = invoices.length > 0 && invoices.every((invoice) => invoice.amountPaidCents != null && Number.isFinite(Number(invoice.amountPaidCents)))
    ? invoices.reduce((total, invoice) => total + Number(invoice.amountPaidCents), 0)
    : null

  return (
    <div className="dashboard-page">
      <PageTitle title="Overview"
        action={<button className="button button-secondary" onClick={() => window.location.reload()}><RefreshCw size={15} /> Refresh</button>} />
      <div className="bento-grid">
        {role === 'CONSUMER' && <section className="bento-card span-4 monthly-bill-card" aria-labelledby="monthly-bill-title">
          <div className="monthly-bill-heading">
            <div><div className="eyebrow">LATEST INVOICE</div><h2 id="monthly-bill-title">{latestInvoice ? formatMonth(latestInvoice.billingMonth) : 'This month'}</h2></div>
            {latestInvoice && <StatusBadge status={latestInvoice.status} overdue={isInvoiceOverdue(latestInvoice)} />}
          </div>
          {invoicesQuery.isLoading ? <LoadingState label="Loading your monthly invoice" /> : invoicesQuery.error ? <ErrorState error={invoicesQuery.error} onRetry={() => invoicesQuery.refetch()} /> : !latestInvoice ? (
            <EmptyState title="No invoice yet" description="Your monthly invoice will appear here after a meter reading is processed." />
          ) : (
            <div className="monthly-bill-content">
              <div className="monthly-bill-amount">
                <span>Balance</span>
                <strong>{formatKes(invoiceAmountDue)}</strong>
                <small>Invoice charge: {formatKes(latestInvoice.currentBillCents)}</small>
              </div>
              <div className="monthly-bill-usage">
                <span>Water consumed</span>
                <strong>{hasConsumptionUnits ? usageLabel : 'Not available'}</strong>
                {!hasConsumptionUnits
                  ? <small>Usage details will appear when provided with your invoice.</small>
                  : null}
              </div>
              <div className="monthly-bill-action">
                {latestInvoice.status === 'UNPAID' && isMpesaEnabled()
                  ? <button className="button button-primary button-full" disabled={payMutation.isPending} onClick={() => setPaymentInvoice(latestInvoice)}>{payMutation.isPending ? 'Sending prompt…' : 'Pay now'}</button>
                  : latestInvoice.status === 'UNPAID'
                    ? <span className="monthly-bill-message">M-Pesa is unavailable. Contact an administrator for payment options.</span>
                  : latestInvoice.status === 'PENDING_PAYMENT'
                    ? <span className="monthly-bill-message">Payment prompt sent. Awaiting confirmation.</span>
                    : latestInvoice.status === 'ADMIN_HOLD'
                      ? <span className="monthly-bill-message">This invoice is under review and cannot be paid yet.</span>
                      : <span className="monthly-bill-message">No payment is currently required.</span>}
                {latestInvoice.status === 'UNPAID' && isMpesaEnabled() && <small>We’ll ask which phone number should receive the M-Pesa prompt.</small>}
              </div>
            </div>
          )}
        </section>}

        {role !== 'CONSUMER' && <section className="bento-card span-3 overview-highlight" aria-label={role === 'ADMIN' ? 'Amount collected' : 'Readings in your log'}>
          <span className="eyebrow">{role === 'ADMIN' ? 'Amount collected' : 'Readings in your log'}</span>
          {role === 'ADMIN'
            ? <strong className="overview-figure">{collectedAmountCents == null ? '—' : formatKes(collectedAmountCents)}</strong>
            : readingsQuery.isLoading || readingsQuery.isFetching
              ? <div className="metric-skeleton" />
              : <strong className="overview-figure">{readings.length.toLocaleString('en-KE')}</strong>}
          {role === 'ADMIN' && collectedAmountCents == null && <small>Not available for all invoices.</small>}
        </section>}

        {role === 'ADMIN' && <section className="bento-card span-1 metric-card" aria-label="Open invoices">
          <div className="metric-head"><span>Open invoices</span></div>
          {invoicesQuery.isLoading ? <div className="metric-skeleton" /> : <strong className="metric-value">{invoiceSummary.openCount.toLocaleString('en-KE')}</strong>}
          {invoicesQuery.error && <span className="metric-error">Could not fetch live data</span>}
        </section>}
        {profileError && <div className="span-4"><ErrorState error={profileError} onRetry={() => refetchProfile()} /></div>}

        {role === 'ADMIN' && <section className="bento-card span-2 cycle-card">
          <div className="card-heading"><div><h3>Register status</h3></div></div>
          {invoicesQuery.isLoading ? <LoadingState label="Loading invoices" /> : invoicesQuery.error ? <ErrorState error={invoicesQuery.error} onRetry={() => invoicesQuery.refetch()} /> :
            <div className="snapshot-row"><div><span>Needs attention</span><b>{invoiceSummary.attentionCount} {invoiceSummary.attentionCount === 1 ? 'invoice' : 'invoices'}</b></div><div><span>Paid invoices</span><b>{invoiceSummary.paidCount}</b></div><Link to="/invoices" className="text-link">Review invoices <ArrowRight size={14} /></Link></div>}
        </section>}

        <section className="bento-card span-2 quick-card">
          <div className="card-heading"><div><h3>Actions</h3></div></div>
          <div className="quick-links">
            {role === 'CONSUMER' && <><Link to="/invoices"><span className="quick-link-icon"><FileText size={16} /></span><span><b>Invoices</b></span><ArrowRight size={16} /></Link><Link to="/profile"><span className="quick-link-icon"><UserRound size={16} /></span><span><b>Profile</b></span><ArrowRight size={16} /></Link></>}
            {role === 'READER' && <><Link to="/readings?action=record"><span className="quick-link-icon"><Plus size={16} /></span><span><b>Add reading</b></span><ArrowRight size={16} /></Link><Link to="/readings"><span className="quick-link-icon"><BookOpenCheck size={16} /></span><span><b>Reading log</b></span><ArrowRight size={16} /></Link></>}
            {role === 'ADMIN' && <><Link to="/accounts"><span className="quick-link-icon"><Users size={16} /></span><span><b>Create account</b></span><ArrowRight size={16} /></Link><Link to="/readings"><span className="quick-link-icon"><Gauge size={16} /></span><span><b>Readings</b></span><ArrowRight size={16} /></Link></>}
          </div>
        </section>

        <section className="bento-card span-2 table-card">
          <div className="card-heading table-heading"><div><h3>{role === 'READER' ? 'Recent readings' : 'Recent invoices'}</h3></div><Link to={role === 'READER' ? '/readings' : '/invoices'} className="text-link">View all <ArrowRight size={14} /></Link></div>
          {role === 'READER' ? <ReadingTable readings={readings.slice(0, 5)} loading={readingsQuery.isLoading} error={readingsQuery.error} retry={() => readingsQuery.refetch()} /> :
            <InvoiceTable invoices={invoices.slice(0, 5)} showConsumption={role === 'CONSUMER'} loading={invoicesQuery.isLoading} error={invoicesQuery.error} retry={() => invoicesQuery.refetch()} />}
        </section>

        {role !== 'READER' && <section className="bento-card span-2 note-card">
          <div><h3>Payment safety</h3><p>Never share your password or payment confirmation code. A payment prompt is not confirmation of payment; your invoice updates after the payment is confirmed.</p><Link to="/profile" className="text-link">Profile <ArrowRight size={14} /></Link></div>
        </section>}
      </div>
      {paymentInvoice && <PaymentDialog
        key={paymentInvoice.id}
        invoice={paymentInvoice}
        initialPhoneNumber={profile?.phoneNumber || user.phoneNumber || ''}
        busy={payMutation.isPending}
        onClose={() => setPaymentInvoice(null)}
        onSubmit={(phoneNumber) => payMutation.mutate({ invoiceId: paymentInvoice.id, phoneNumber })}
      />}
    </div>
  )
}

export function InvoiceTable({ invoices, showConsumption = false, loading, error, retry }) {
  if (loading) return <LoadingState label="Loading invoice history" />
  if (error) return <ErrorState error={error} onRetry={retry} />
  if (!invoices.length) return <EmptyState title="No invoices yet" description="Invoices created for your account will appear here." />
  return <div className="table-scroll mobile-stack-table"><table><thead><tr><th>Billing period</th>{showConsumption && <th>Usage</th>}<th>Due date</th><th>Balance</th><th>Status</th></tr></thead><tbody>{invoices.map((invoice) => {
    const overdue = isInvoiceOverdue(invoice)
    return <tr key={invoice.id}><td data-label="Billing period"><b>{formatMonth(invoice.billingMonth)}</b><small className="table-subtext">Invoice {String(invoice.id).slice(0, 8)}</small></td>{showConsumption && <td data-label="Usage">{invoiceUsageLabel(invoice.consumptionUnits)}</td>}<td data-label="Due date">{invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td><td data-label="Balance" className={`money-cell${overdue ? ' overdue-balance' : ''}`}>{formatKes(invoice.closingReceivableCents ?? invoice.currentBillCents)}</td><td data-label="Status"><StatusBadge status={invoice.status} overdue={overdue} /></td></tr>
  })}</tbody></table></div>
}

export function ReadingTable({ readings, loading, error, retry }) {
  if (loading) return <LoadingState label="Loading reading history" />
  if (error) return <ErrorState error={error} onRetry={retry} />
  if (!readings.length) return <EmptyState icon={Gauge} title="No readings this month" description="Meter readings you record will appear in this field log." />
<<<<<<< HEAD
  return <div className="table-scroll mobile-stack-table"><table><thead><tr><th>Customer</th><th>Reading</th><th>Recorded</th><th>Review</th></tr></thead><tbody>{readings.map((reading) => <tr key={reading.id}><td data-label="Customer"><b>{reading.customer?.firstName ? `${reading.customer.firstName} ${reading.customer.lastName || ''}` : reading.customerId || 'Customer'}</b><small className="table-subtext">{reading.customer?.accountNumber || reading.customerId || '—'}</small></td><td data-label="Reading" className="money-cell">{reading.currentReading?.toLocaleString('en-KE') ?? '—'} units</td><td data-label="Recorded">{reading.createdAt ? new Date(reading.createdAt).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' }) : '—'}</td><td data-label="Review">{reading.usageReview?.onHold ? <span className="review-flag">Review</span> : <span className="review-clear">Clear</span>}</td></tr>)}</tbody></table></div>
=======
  return <div className="table-scroll"><table><thead><tr><th>Customer</th><th>Reading</th><th>Recorded</th><th>Review</th></tr></thead><tbody>{readings.map((reading) => <tr key={reading.id}><td><b>{customerName(reading.customer) || reading.customerId || 'Customer'}</b><small className="table-subtext">{reading.customer?.accountNumber || reading.customerId || '—'}</small></td><td className="money-cell">{reading.currentReading?.toLocaleString('en-KE') ?? '—'} units</td><td>{reading.createdAt ? new Date(reading.createdAt).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' }) : '—'}</td><td>{reading.usageReview?.onHold ? <span className="review-flag">Review</span> : <span className="review-clear">Clear</span>}</td></tr>)}</tbody></table></div>
>>>>>>> c45727c (I found a data-shape mismatch: reading rows return a customer.name, while the UI expects firstName; invoice names are nested under reading.customer, but the UI looks at a top-level customer. I’ll align the display with the actual response fields and ensure invoice responses include full name/account details)
}
