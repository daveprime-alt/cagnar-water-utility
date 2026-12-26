import { ApiError } from '../services/api.js'

export function nameOf(user) {
  return [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Account'
}

export function customerName(customer) {
  return customer?.name?.trim()
    || [customer?.firstName, customer?.middleName, customer?.lastName].filter(Boolean).join(' ')
    || null
}

export function getMessage(error) {
  if (error instanceof ApiError) return error.message
  return error?.message || 'Something went wrong. Please try again.'
}
