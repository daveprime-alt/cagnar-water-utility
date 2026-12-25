import assert from 'node:assert/strict'
import test from 'node:test'
import { extractMpesaConfirmation } from './mpesaMessage.js'

test('extracts receipt, received amount, and East Africa transaction date', () => {
  const message = 'TQ12345678 Confirmed.You have received Ksh1,250.50 from JOHN DOE 254712345678 on 25/12/26 at 2:17 PM. New M-PESA balance is Ksh9,500.00.'
  assert.deepEqual(extractMpesaConfirmation(message), {
    receiptCode: 'TQ12345678',
    amountCents: 125050,
    paidAt: '2026-12-25T14:17:00.000+03:00',
  })
})

test('ignores transaction cost and account balance', () => {
  const message = 'Confirmed. Ksh2,000.00 sent to Example on 25/12/2026 at 10:30 AM. Transaction cost, Ksh28.00. New M-PESA balance is Ksh7,000.00.'
  const extracted = extractMpesaConfirmation(message)
  assert.equal(extracted.amountCents, 200000)
})

test('leaves unclear values blank instead of guessing', () => {
  assert.deepEqual(extractMpesaConfirmation('An unrelated M-PESA message'), {
    receiptCode: '',
    amountCents: null,
    paidAt: '',
  })
})

test('leaves the date blank when the message does not specify a transaction time', () => {
  const extracted = extractMpesaConfirmation('Confirmed. Ksh200.00 received on 25/12/2026.')
  assert.equal(extracted.paidAt, '')
})
