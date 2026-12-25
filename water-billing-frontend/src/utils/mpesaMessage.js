function toSafeIntegerAmount(rawAmount) {
  const normalized = rawAmount.replace(/,/g, '').trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null
  const [whole, fraction = ''] = normalized.split('.')
  const cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  return Number.isSafeInteger(cents) ? cents : null
}

function parseReceiptCode(message) {
  const patterns = [
    /^\s*([A-Z0-9]{10})\s+(?:Confirmed\b)/im,
    /\b(?:Receipt(?:\s*(?:No\.?|Number|Code))?|Transaction(?:\s*(?:ID|No\.?|Number))?|Confirmation(?:\s*code)?)\s*[:#-]?\s*([A-Z0-9]{10})\b/i,
  ]
  for (const pattern of patterns) {
    const match = message.normalize('NFKC').match(pattern)
    if (match?.[1]) return match[1].replace(/[\s-]/g, '').toUpperCase()
  }
  return ''
}

function parseAmount(message) {
  const amountPattern = /(?:Ksh(?:s)?\.?|KES)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi
  const receivedPattern = /\b(?:received|paid|sent|transferred)\b[^\n]{0,80}?/i
  const candidates = []
  for (const match of message.matchAll(amountPattern)) {
    const contextStart = Math.max(0, match.index - 60)
    const contextEnd = Math.min(message.length, match.index + match[0].length + 30)
    candidates.push({
      cents: toSafeIntegerAmount(match[1]),
      context: message.slice(contextStart, contextEnd),
    })
  }

  const relevant = candidates.filter(({ context }) => receivedPattern.test(context))
    .filter(({ context }) => !/\b(?:balance|cost|charge|fee)\b/i.test(context))
  if (relevant.length === 1) return relevant[0].cents
  return null
}

function parseEastAfricaDate(message) {
  const numeric = message.match(/\bon\s+(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})(?:\s+at\s+(\d{1,2}:\d{2}(?:\s*[AP]M)?))?/i)
  if (numeric) {
    let year = Number(numeric[3])
    if (year < 100) year += 2000
    const month = Number(numeric[2])
    const day = Number(numeric[1])
    if (month < 1 || month > 12 || day < 1 || day > 31) return ''
    const date = new Date(Date.UTC(year, month - 1, day))
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return ''

    const datePart = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    if (!numeric[4]) return ''

    const clock = numeric[4].trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/i)
    if (!clock) return ''
    let hour = Number(clock[1])
    const minute = Number(clock[2])
    if (minute > 59) return ''
    if (clock[3]) {
      const meridiem = clock[3].toUpperCase()
      if (hour < 1 || hour > 12) return ''
      hour = hour % 12 + (meridiem === 'PM' ? 12 : 0)
    } else if (hour > 23) {
      return ''
    }
    return `${datePart}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000+03:00`
  }

  const named = message.match(/\bon\s+(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})(?:\s+at\s+(\d{1,2}:\d{2}(?:\s*[AP]M)?))?/i)
  if (!named) return ''
  const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
  const monthName = named[2].toLowerCase()
  const month = monthNames.findIndex((name) => name === monthName || name.slice(0, 3) === monthName.slice(0, 3))
  if (month < 0) return ''
  const day = Number(named[1])
  const year = Number(named[3])
  const date = new Date(Date.UTC(year, month, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return ''
  const datePart = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  if (!named[4]) return ''
  const clock = named[4].trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/i)
  if (!clock) return ''
  let hour = Number(clock[1])
  const minute = Number(clock[2])
  if (minute > 59) return ''
  if (clock[3]) {
    const meridiem = clock[3].toUpperCase()
    if (hour < 1 || hour > 12) return ''
    hour = hour % 12 + (meridiem === 'PM' ? 12 : 0)
  } else if (hour > 23) {
    return ''
  }
  return `${datePart}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000+03:00`
}

export function extractMpesaConfirmation(message) {
  if (typeof message !== 'string') {
    return { receiptCode: '', amountCents: null, paidAt: '' }
  }
  const normalized = message.normalize('NFKC')
  return {
    receiptCode: parseReceiptCode(normalized),
    amountCents: parseAmount(normalized),
    paidAt: parseEastAfricaDate(normalized),
  }
}
