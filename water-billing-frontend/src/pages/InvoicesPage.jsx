import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock3, MoreHorizontal, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api, formatKes, formatMonth, isMpesaEnabled } from '../services/api.js'
import { useAuthStore } from '../stores/authStore.js'
import { customerName, getMessage } from '../utils/formatters.js'
import { invoiceUsageLabel, isInvoiceOverdue, latestNonCancelledInvoiceIds, latestReceivableBalance, summarizeInvoices } from '../utils/invoices.js'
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
  const [openMenuId, setOpenMenuId] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const openMenuRef = useRef(null)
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
  const latestNonCancelledIds = latestNonCancelledInvoiceIds(invoices)
  const openMenuInvoice = invoices.find((invoice) => invoice.id === openMenuId)
  const manualPaymentInvoice = invoices.find((invoice) => invoice.id === manualPaymentId)
  const balanceDue = role === 'CONSUMER' ? latestReceivableBalance(invoices) : summary.outstandingBalanceCents
  const title = 'Invoices'

  useEffect(() => {
    if (!openMenuId) return undefined
    const closeMenu = () => {
      setOpenMenuId(null)
      setMenuPosition(null)
    }
    const closeOnOutsideClick = (event) => {
      if (!openMenuRef.current?.contains(event.target) && !event.target.closest?.('.invoice-actions-trigger')) closeMenu()
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') closeMenu()
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    window.addEventListener('resize', closeMenu)
    window.addEventListener('scroll', closeMenu, true)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
      window.removeEventListener('resize', closeMenu)
      window.removeEventListener('scroll', closeMenu, true)
    }
  }, [openMenuId])

  const closeActionMenu = () => {
    setOpenMenuId(null)
    setMenuPosition(null)
  }

  return <>
    <PageTitle title={title} />
    <div className="page-grid">
      <section className="bento-card span-3 invoice-main">
        <div className="card-heading"><div><div className="eyebrow">{role === 'ADMIN' ? 'INVOICE REGISTER' : 'YOUR BILLS'}</div><h3>{role === 'ADMIN' ? 'Invoices in register' : 'Bill history'}</h3></div><button className="icon-button" aria-label="Refresh invoices" onClick={() => invoicesQuery.refetch()}><RefreshCw size={16} /></button></div>
        {invoicesQuery.isLoading ? <LoadingState label="Loading invoices" /> : invoicesQuery.error ? <ErrorState error={invoicesQuery.error} onRetry={() => invoicesQuery.refetch()} /> : !invoices.length ? <EmptyState title="No invoices found" description={role === 'ADMIN' ? 'Invoices will appear when readings are processed.' : 'Your invoices will appear here once they have been generated.'} /> :
          <div className="table-scroll mobile-stack-table"><table><thead><tr>{role === 'ADMIN' && <th>Customer</th>}<th>Billing period</th>{role === 'CONSUMER' && <th>Usage</th>}<th>Due date</th><th>Current bill</th><th>Amount paid</th><th>Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>{invoices.map((invoice) => {
            const overdue = isInvoiceOverdue(invoice)
            return <tr key={invoice.id}>
            {role === 'ADMIN' && <td data-label="Customer"><b>{customerName(invoice.customer) || customerName(invoice.reading?.customer) || 'Customer'}</b><small className="table-subtext">{invoice.customer?.accountNumber || invoice.reading?.customer?.accountNumber || '—'}</small></td>}
            <td data-label="Billing period"><b>{formatMonth(invoice.billingMonth)}</b><small className="table-subtext">{String(invoice.id).slice(0, 8)}</small></td>
            {role === 'CONSUMER' && <td data-label="Usage">{invoiceUsageLabel(invoice.consumptionUnits)}</td>}
            <td data-label="Due date">{invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString('en-KE') : '—'}</td>
            <td data-label="Current bill" className="money-cell">{formatKes(invoice.currentBillCents)}</td>
            <td data-label="Amount paid" className="money-cell">{invoice.amountPaidCents == null ? 'Unknown' : formatKes(invoice.amountPaidCents)}</td>
            <td data-label="Balance" className={`money-cell${overdue ? ' overdue-balance' : ''}`}>{formatKes(invoice.balanceCents ?? invoice.closingReceivableCents)}</td>
            <td data-label="Status"><StatusBadge status={invoice.status} overdue={overdue} /></td>
            <td data-label="Action">{role === 'CONSUMER' && invoice.status === 'UNPAID' && isMpesaEnabled() ? <button className="button button-small button-primary" disabled={payMutation.isPending} onClick={() => setPaymentId(invoice.id)}>Pay now</button> :
              role === 'ADMIN' ? <button
                type="button"
                className="user-row-menu-trigger invoice-actions-trigger"
                aria-label={`Invoice actions for ${customerName(invoice.customer) || customerName(invoice.reading?.customer) || 'customer'}`}
                aria-haspopup="menu"
                aria-expanded={openMenuId === invoice.id}
                onClick={(event) => {
                  if (openMenuId === invoice.id) {
                    closeActionMenu()
                    return
                  }
                  const rect = event.currentTarget.getBoundingClientRect()
                  setMenuPosition({
                    top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 228)),
                    right: Math.max(8, window.innerWidth - rect.right),
                  })
                  setOpenMenuId(invoice.id)
                }}
              ><MoreHorizontal size={20} /></button> : <span className="muted-cell">—</span>}</td>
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
    {role === 'ADMIN' && openMenuInvoice && menuPosition && createPortal(
      <div className="user-row-menu-popover" role="menu" ref={openMenuRef} style={{ top: menuPosition.top, right: menuPosition.right }}>
        {latestNonCancelledIds.has(openMenuInvoice.id) && openMenuInvoice.status === 'UNPAID' && <button type="button" role="menuitem" onClick={() => { closeActionMenu(); setManualPaymentId(openMenuInvoice.id) }}>Record payment</button>}
        {latestNonCancelledIds.has(openMenuInvoice.id) && openMenuInvoice.status === 'PENDING_PAYMENT' && <>
          <button type="button" role="menuitem" onClick={() => {
            closeActionMenu()
            const reason = window.prompt('Statement review reason / reconciliation note:')
            if (reason) releaseMpesaMutation.mutate({ id: openMenuInvoice.id, reason })
          }}>Release pending</button>
          <button type="button" role="menuitem" onClick={() => {
            closeActionMenu()
            const receiptCode = window.prompt('Confirmed M-Pesa receipt code:')
            if (receiptCode) confirmMpesaMutation.mutate({ id: openMenuInvoice.id, receiptCode })
          }}>Confirm M-Pesa</button>
        </>}
        <button type="button" role="menuitem" onClick={() => { closeActionMenu(); setHistoryId(openMenuInvoice.id) }}>Payment history</button>
        {!['PAID', 'CANCELLED'].includes(openMenuInvoice.status) && <button type="button" role="menuitem" className="user-row-menu-danger" onClick={() => { closeActionMenu(); setCancelId(openMenuInvoice.id) }}>Cancel invoice</button>}
        {['UNPAID', 'ADMIN_HOLD'].includes(openMenuInvoice.status) && <button type="button" role="menuitem" className="user-row-menu-danger" onClick={() => { closeActionMenu(); setDeleteId(openMenuInvoice.id) }}>Delete invoice</button>}
      </div>,
      document.body,
    )}
    {paymentId && invoices.find((invoice) => invoice.id === paymentId) && <PaymentDialog
      key={paymentId}
      invoice={invoices.find((invoice) => invoice.id === paymentId)}
      initialPhoneNumber={user.phoneNumber || ''}
      busy={payMutation.isPending}
      onClose={() => setPaymentId(null)}
      onSubmit={(phoneNumber) => payMutation.mutate({ id: paymentId, phoneNumber })}
    />}
    {manualPaymentInvoice && <ManualPaymentDialog
      invoice={manualPaymentInvoice}
      busy={manualPaymentMutation.isPending}
      onClose={() => setManualPaymentId(null)}
      onSubmit={(body) => manualPaymentMutation.mutate({ id: manualPaymentInvoice.id, body })}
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
