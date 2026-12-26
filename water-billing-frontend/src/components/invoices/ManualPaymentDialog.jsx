import { useState } from 'react'
import { Field, Modal } from '../ui/index.jsx'
import { formatMonth } from '../../services/api.js'
import { customerName } from '../../utils/formatters.js'
import { extractMpesaConfirmation } from '../../utils/mpesaMessage.js'

export function ManualPaymentDialog({ invoice, busy = false, onClose, onSubmit }) {
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('CASH')
  const [paidAt, setPaidAt] = useState('')
  const [reference, setReference] = useState('')
  const [error, setError] = useState('')
  const [confirmationMessage, setConfirmationMessage] = useState('')
  const [extracted, setExtracted] = useState(false)

  const handleSubmit = (event) => {
    event.preventDefault()
    const parsed = Number(amount)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a positive payment amount.')
      return
    }
    if (!paidAt) {
      setError('Enter the payment date and time.')
      return
    }
    if (method === 'MPESA' && !reference.trim()) {
      setError('Enter the M-Pesa receipt code.')
      return
    }
    if (confirmationMessage.trim() && !extracted) {
      setError('Extract and review the pasted message before recording the payment.')
      return
    }
    setError('')
    onSubmit({
      amountCents: Math.round(parsed * 100),
      paidAt: new Date(`${paidAt}:00.000+03:00`).toISOString(),
      method,
      reference: reference.trim() || null,
      idempotencyKey: crypto.randomUUID(),
    })
  }

  const handleExtract = () => {
    setError('')
    const result = extractMpesaConfirmation(confirmationMessage)
    if (method !== 'MPESA') setMethod('MPESA')
    setReference(result.receiptCode)
    setAmount(result.amountCents === null ? '' : (result.amountCents / 100).toFixed(2))
    setPaidAt(result.paidAt ? result.paidAt.slice(0, 16) : '')
    setExtracted(true)
  }

  const clearPaste = () => {
    setConfirmationMessage('')
  }

  return (
    <Modal title="Record manual payment" onClose={onClose}>
      <p className="modal-intro">
        {invoice && <>Record payment for <b>{customerName(invoice.reading?.customer) || 'customer'}</b> · {invoice.reading?.customer?.accountNumber || invoice.reading?.customerId || 'account unavailable'} · {formatMonth(invoice.billingMonth)}. </>}
        This payment will be applied to the latest non-cancelled invoice.
      </p>
      <form className="form-stack" onSubmit={handleSubmit}>
        <Field label="Paste M-Pesa confirmation message" hint="The message is used only to pre-fill fields for review. It is not saved or sent to the server.">
          <textarea
            rows="5"
            value={confirmationMessage}
            onChange={(event) => {
              setConfirmationMessage(event.target.value)
              setExtracted(false)
            }}
          />
        </Field>
        <div className="modal-actions">
          <button type="button" className="button button-secondary" onClick={clearPaste} disabled={!confirmationMessage}>Clear pasted message</button>
          <button type="button" className="button button-primary" onClick={handleExtract} disabled={!confirmationMessage.trim()}>Extract and review</button>
        </div>
        {extracted && (
          <p className="modal-intro">
            Review the extracted values below. Missing or unclear values remain blank for manual entry.
          </p>
        )}
        <Field label="Amount (KSh)" error={error}>
          <input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
        <Field label="Method">
          <select value={method} onChange={(event) => setMethod(event.target.value)}>
            <option value="CASH">Cash</option>
            <option value="BANK">Bank</option>
            <option value="MPESA">M-Pesa</option>
          </select>
        </Field>
        <Field label="Payment date">
          <input type="datetime-local" value={paidAt} onChange={(event) => setPaidAt(event.target.value)} />
        </Field>
        <Field label={method === 'MPESA' ? 'M-Pesa receipt code' : 'Reference (optional)'}>
          <input value={reference} onChange={(event) => setReference(event.target.value)} />
        </Field>
        <div className="modal-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Recording…' : 'Record payment'}</button>
        </div>
      </form>
    </Modal>
  )
}
