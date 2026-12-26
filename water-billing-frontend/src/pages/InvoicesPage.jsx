import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock3, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api, formatKes, formatMonth, isMpesaEnabled } from '../services/api.js'
import { useAuthStore } from '../stores/authStore.js'
<<<<<<< HEAD
import { getMessage } from '../utils/formatters.js'
import { invoiceUsageLabel, isInvoiceOverdue, latestReceivableBalance, summarizeInvoices } from '../utils/invoices.js'
=======
import { customerName, getMessage } from '../utils/formatters.js'
import { invoiceUsageLabel, latestReceivableBalance, summarizeInvoices } from '../utils/invoices.js'
>>>>>>> c45727c (I found a data-shape mismatch: reading rows return a customer.name, while the UI expects firstName; invoice names are nested under reading.customer, but the UI looks at a top-level customer. I’ll align the display with the actual response fields and ensure invoice responses include full name/account details)
import { notifyError } from '../utils/notifications.js'
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, Modal, PageTitle, StatusBadge } from '../components/ui/index.jsx'
import { PaymentDialog } from '../components/invoices/PaymentDialog.jsx'
import { ManualPaymentDialog } from '../components/invoices/ManualPaymentDialog.jsx'

export function InvoicesPage() {
  const user = useAuthStore((state) => state.user)
  const role = user.role
  const queryClient = useQueryClient()
  const invoicesQuery = useQuery({ queryKey: ['invoices', role], queryFn: role === 'ADMIN' ? api.getInvoices : api.getMyBills })
  const [paymentId, setPaymentId] = useState(null)
  const [cancelId, setCancelId] = useState(null)
  const [deleteId, setDeleteId] = useState(null)
  const [manualPaymentId, setManualPaymentId] = useState(null)
  const [historyId, setHistoryId] = useState(null)
  const payMutation = useMutation({
    mutationFn: ({ id, phoneNumber }) => api.payInvoice(id, { phoneNumber }),
    onSuccess: async (result) => {
      toast.success(`${result?.message || 'Payment prompt sent.'} Your invoice will update after payment is confirmed.`)
      setPaymentId(null)
      await queryClient.invalidateQueries({ queryKey: ['invoices'] })
      await invoicesQuery.refetch()
    },
    onError: (error) => notifyError(getMessage(error)),
  })
  const cancelMutation = useMutation({
    mutationFn: (id) => api.cancelInvoice(id),
    onSuccess: () => { toast.success('Invoice cancelled.'); setCancelId(null); queryClient.invalidateQueries({ queryKey: ['invoices'] }) },
    onError: (error) => { setCancelId(null); notifyError(getMessage(error)) },
  })
  const deleteMutation = useMutation({
    mutationFn: api.deleteInvoice,
    onSuccess: async () => {
      toast.success('Invoice deleted.')
      setDeleteId(null)
      await queryClient.invalidateQueries({ queryKey: ['invoices'] })
      await invoicesQuery.refetch()
    },
    onError: (error) => { setDeleteId(null); notifyError(getMessage(error)) },
  })
  const manualPaymentMutation = useMutation({
    mutationFn: ({ id, body }) => api.recordManualPayment(id, body),
    onSuccess: async () => {
      toast.success('Manual payment recorded.')
      setManualPaymentId(null)
      await invoicesQuery.refetch()
    },
    onError: (error) => notifyError(getMessage(error)),
  })
  const reverseMutation = useMutation({
    mutationFn: ({ paymentId, reason }) => api.reversePayment(paymentId, { reason }),
    onSuccess: async () => {
      toast.success('Payment reversed.')
      await invoicesQuery.refetch()
      await historyQuery.refetch()
    },
    onError: (error) => notifyError(getMessage(error)),
  })
  const releaseMpesaMutation = useMutation({
    mutationFn: ({ id, reason }) => api.releasePendingMpesa(id, { reason }),
    onSuccess: async () => {
      toast.success('Pending M-Pesa transaction released.')
      await invoicesQuery.refetch()
    },
    onError: (error) => notifyError(getMessage(error)),
  })
  const confirmMpesaMutation = useMutation({
    mutationFn: ({ id, receiptCode }) => api.confirmPendingMpesa(id, { receiptCode }),
    onSuccess: async () => {
      toast.success('M-Pesa transaction confirmed.')
      await invoicesQuery.refetch()
    },
    onError: (error) => notifyError(getMessage(error)),
  })
  const historyQuery = useQuery({
    queryKey: ['payment-history', historyId],
    queryFn: () => api.getPaymentHistory(historyId),
    enabled: Boolean(historyId),
  })
  const invoices = Array.isArray(invoicesQuery.data) ? invoicesQuery.data : []
  const summary = summarizeInvoices(invoices)
  const latestNonCancelled = invoices.find((invoice) => invoice.status !== 'CANCELLED')
  const balanceDue = role === 'CONSUMER' ? latestReceivableBalance(invoices) : summary.outstandingBalanceCents
  const title = 'Invoices'
  return <>
    <PageTitle title={title} />
    <div className="page-grid">
      <section className="bento-card span-3 invoice-main">
        <div className="card-heading"><div><div className="eyebrow">{role === 'ADMIN' ? 'INVOICE REGISTER' : 'YOUR BILLS'}</div><h3>{role === 'ADMIN' ? 'Invoices in register' : 'Bill history'}</h3></div><button className="icon-button" aria-label="Refresh invoices" onClick={() => invoicesQuery.refetch()}><RefreshCw size={16} /></button></div>
        {invoicesQuery.isLoading ? <LoadingState label="Loading invoices" /> : invoicesQuery.error ? <ErrorState error={invoicesQuery.error} onRetry={() => invoicesQuery.refetch()} /> : !invoices.length ? <EmptyState title="No invoices found" description={role === 'ADMIN' ? 'Invoices will appear when readings are processed.' : 'Your invoices will appear here once they have been generated.'} /> :
<<<<<<< HEAD
          <div className="table-scroll mobile-stack-table"><table><thead><tr>{role === 'ADMIN' && <th>Customer</th>}<th>Billing period</th>{role === 'CONSUMER' && <th>Usage</th>}<th>Due date</th><th>Current bill</th><th>Amount paid</th><th>Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>{invoices.map((invoice) => {
            const overdue = isInvoiceOverdue(invoice)
            return <tr key={invoice.id}>
            {role === 'ADMIN' && <td data-label="Customer"><b>{invoice.customer?.firstName ? `${invoice.customer.firstName} ${invoice.customer.lastName || ''}` : 'Customer'}</b><small className="table-subtext">{invoice.customer?.accountNumber || '—'}</small></td>}
            <td data-label="Billing period"><b>{formatMonth(invoice.billingMonth)}</b><small className="table-subtext">{String(invoice.id).slice(0, 8)}</small></td>
            {role === 'CONSUMER' && <td data-label="Usage">{invoiceUsageLabel(invoice.consumptionUnits)}</td>}
            <td data-label="Due date">{invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString('en-KE') : '—'}</td>
            <td data-label="Current bill" className="money-cell">{formatKes(invoice.currentBillCents)}</td>
            <td data-label="Amount paid" className="money-cell">{invoice.amountPaidCents == null ? 'Unknown' : formatKes(invoice.amountPaidCents)}</td>
            <td data-label="Balance" className={`money-cell${overdue ? ' overdue-balance' : ''}`}>{formatKes(invoice.balanceCents ?? invoice.closingReceivableCents)}</td>
            <td data-label="Status"><StatusBadge status={invoice.status} overdue={overdue} /></td>
            <td data-label="Action">{role === 'CONSUMER' && invoice.status === 'UNPAID' && isMpesaEnabled() ? <button className="button button-small button-primary" disabled={payMutation.isPending} onClick={() => setPaymentId(invoice.id)}>Pay now</button> :
=======
          <div className="table-scroll"><table><thead><tr>{role === 'ADMIN' && <th>Customer</th>}<th>Billing period</th>{role === 'CONSUMER' && <th>Usage</th>}<th>Due date</th><th>Current bill</th><th>Amount paid</th><th>Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>{invoices.map((invoice) => <tr key={invoice.id}>
            {role === 'ADMIN' && <td><b>{customerName(invoice.customer) || customerName(invoice.reading?.customer) || 'Customer'}</b><small className="table-subtext">{invoice.customer?.accountNumber || invoice.reading?.customer?.accountNumber || '—'}</small></td>}
            <td><b>{formatMonth(invoice.billingMonth)}</b><small className="table-subtext">{String(invoice.id).slice(0, 8)}</small></td>
            {role === 'CONSUMER' && <td>{invoiceUsageLabel(invoice.consumptionUnits)}</td>}
            <td>{invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString('en-KE') : '—'}</td>
            <td>{formatKes(invoice.currentBillCents)}</td><td>{invoice.amountPaidCents == null ? 'Unknown' : formatKes(invoice.amountPaidCents)}</td><td className="money-cell">{formatKes(invoice.balanceCents ?? invoice.closingReceivableCents)}</td><td><StatusBadge status={invoice.status} /></td>
            <td>{role === 'CONSUMER' && invoice.status === 'UNPAID' && isMpesaEnabled() ? <button className="button button-small button-primary" disabled={payMutation.isPending} onClick={() => setPaymentId(invoice.id)}>Pay now</button> :
>>>>>>> c45727c (I found a data-shape mismatch: reading rows return a customer.name, while the UI expects firstName; invoice names are nested under reading.customer, but the UI looks at a top-level customer. I’ll align the display with the actual response fields and ensure invoice responses include full name/account details)
              role === 'ADMIN' ? <div className="table-actions">
                {latestNonCancelled?.id === invoice.id && invoice.status === 'UNPAID' && <button className="button button-small button-primary" onClick={() => setManualPaymentId(invoice.id)}>Record payment</button>}
                {latestNonCancelled?.id === invoice.id && invoice.status === 'PENDING_PAYMENT' && <button className="button button-small button-secondary" onClick={() => {
                  const reason = window.prompt('Statement review reason / reconciliation note:')
                  if (reason) releaseMpesaMutation.mutate({ id: invoice.id, reason })
                }}>Release pending</button>}
                {latestNonCancelled?.id === invoice.id && invoice.status === 'PENDING_PAYMENT' && <button className="button button-small button-primary" onClick={() => {
                  const receiptCode = window.prompt('Confirmed M-Pesa receipt code:')
                  if (receiptCode) confirmMpesaMutation.mutate({ id: invoice.id, receiptCode })
                }}>Confirm M-Pesa</button>}
                <button className="button button-small button-secondary" onClick={() => setHistoryId(invoice.id)}>History</button>
                {!['PAID', 'CANCELLED'].includes(invoice.status) && <button className="button button-small button-danger" onClick={() => setCancelId(invoice.id)}>Cancel</button>}
                {['UNPAID', 'ADMIN_HOLD'].includes(invoice.status) && <button className="button button-small button-danger" onClick={() => setDeleteId(invoice.id)}>Delete</button>}
              </div> : <span className="muted-cell">—</span>}</td>
            </tr>
          })}</tbody></table></div>}
        {payMutation.error && <ErrorState error={payMutation.error} />}
      </section>
      <aside className="bento-card span-1 invoice-summary">
        <div className="eyebrow">{role === 'ADMIN' ? 'ADMIN INVOICE REGISTER' : 'YOUR BILL SUMMARY'}</div><h3>{role === 'ADMIN' ? 'Invoice register' : 'Balance due'}</h3>
        <strong className="summary-amount">{formatKes(balanceDue)}</strong><span className="summary-label">{role === 'ADMIN' ? 'Outstanding balance in this register' : 'Outstanding balance carried forward on your latest bill'}</span>
        <div className="summary-divider" />
        <div className="summary-row"><span>{role === 'ADMIN' ? 'Invoices in register' : 'Your invoices'}</span><b>{invoicesQuery.isLoading ? '—' : summary.invoiceCount}</b></div>
        <div className="summary-row"><span>Payment pending</span><b>{invoicesQuery.isLoading ? '—' : summary.pendingCount}</b></div>
        <div className="summary-row"><span>On admin hold</span><b>{invoicesQuery.isLoading ? '—' : summary.adminHoldCount}</b></div>
        {role === 'CONSUMER' && <div className="notice notice-info"><Clock3 size={16} /><div><strong>Payment confirmation</strong><p>A sent prompt is not proof of payment. Your invoice updates after the payment is confirmed.</p></div></div>}
      </aside>
    </div>
    {paymentId && invoices.find((invoice) => invoice.id === paymentId) && <PaymentDialog
      key={paymentId}
      invoice={invoices.find((invoice) => invoice.id === paymentId)}
      initialPhoneNumber={user.phoneNumber || ''}
      busy={payMutation.isPending}
      onClose={() => setPaymentId(null)}
      onSubmit={(phoneNumber) => payMutation.mutate({ id: paymentId, phoneNumber })}
    />}
    {manualPaymentId && <ManualPaymentDialog
      busy={manualPaymentMutation.isPending}
      onClose={() => setManualPaymentId(null)}
      onSubmit={(body) => manualPaymentMutation.mutate({ id: manualPaymentId, body })}
    />}
    {historyId && <Modal title="Payment history" onClose={() => setHistoryId(null)}>
      {historyQuery.isLoading ? <LoadingState label="Loading payment history" /> :
        historyQuery.error ? <ErrorState error={historyQuery.error} onRetry={() => historyQuery.refetch()} /> :
          <div className="form-stack">
            <div><b>Amount due:</b> {formatKes(historyQuery.data?.amountDueCents)}</div>
            <div><b>Amount paid:</b> {historyQuery.data?.amountPaidCents == null ? 'Unknown' : formatKes(historyQuery.data.amountPaidCents)}</div>
            <div><b>Balance:</b> {formatKes(historyQuery.data?.balanceCents)}</div>
            {historyQuery.data?.legacyPaidDetails && <p>{historyQuery.data.legacyPaidDetails}</p>}
            <div className="notice notice-warning reversal-warning">Reversals change the account balance and cannot be undone.</div>
            {(historyQuery.data?.payments ?? []).map((payment) => <div className="notice notice-info" key={payment.id}>
              <div>
                <b>{formatKes(payment.amountCents)} · {payment.method}</b>
                <p>{payment.paidAt ? new Date(payment.paidAt).toLocaleString('en-KE') : 'Date unavailable'}{payment.reference ? ` · ${payment.reference}` : ''}</p>
                {payment.reversed
                  ? <p>Reversed: {payment.reversal?.reason}</p>
                  : <button className="button button-small button-danger" disabled={reverseMutation.isPending} onClick={() => {
                    const reason = window.prompt('Reversing this payment changes the account balance and cannot be undone. Enter a reason:')
                    if (reason) reverseMutation.mutate({ paymentId: payment.id, reason })
                  }}>Reverse</button>}
              </div>
            </div>)}
            {(historyQuery.data?.deficits ?? []).map((deficit) => <div className="notice notice-warning" key={deficit.id}>
              <b>Applied deficit: {formatKes(deficit.amountCents)}</b>
              <p>{deficit.reason}</p>
            </div>)}
          </div>}
    </Modal>}
    {cancelId && <ConfirmDialog title="Cancel this invoice?" description="This action cannot be undone. Please verify the invoice before confirming." confirmLabel="Cancel invoice" danger busy={cancelMutation.isPending} onClose={() => setCancelId(null)} onConfirm={() => cancelMutation.mutate(cancelId)} />}
    {deleteId && <ConfirmDialog title="Delete this invoice?" description="This permanently removes an unpaid or held invoice. Invoices with payment or ledger history, or later readings that depend on the balance, cannot be deleted." confirmLabel="Delete invoice" danger busy={deleteMutation.isPending} onClose={() => setDeleteId(null)} onConfirm={() => deleteMutation.mutate(deleteId)} />}
  </>
}
