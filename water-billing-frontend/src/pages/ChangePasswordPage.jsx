import { Link, useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod/v3'
import { AlertCircle, ArrowRight, LoaderCircle, Droplets } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../services/api.js'
import { useAuthStore } from '../stores/authStore.js'
import { getMessage } from '../utils/formatters.js'
import { notifyError } from '../utils/notifications.js'
import { Field, PasswordInput } from '../components/ui/index.jsx'

function matchesPhoneNumber(value, phoneNumber) {
  const digits = value.replace(/\D/g, '')
  const normalized = /^0[71]\d{8}$/.test(digits)
    ? `254${digits.slice(1)}`
    : digits
  return value === phoneNumber || normalized === phoneNumber
}

export function ChangePasswordPage() {
  const clearSession = useAuthStore((state) => state.clearSession)
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const mustChangePassword = useAuthStore((state) => state.mustChangePassword)
  const roleClass = `role-${(user?.role || 'CONSUMER').toLowerCase()}`
  const schema = z.object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z.string().min(8, 'Use at least 8 characters').refine((value) => new TextEncoder().encode(value).length <= 72, 'Password must be no more than 72 UTF-8 bytes'),
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  }).refine((value) => value.newPassword === value.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' })
    .refine((value) => !matchesPhoneNumber(value.newPassword, user?.phoneNumber), { path: ['newPassword'], message: 'Your password cannot be your phone number' })
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema) })
  const mutation = useMutation({
    mutationFn: (values) => api.changePassword({ currentPassword: values.currentPassword, newPassword: values.newPassword }),
    onSuccess: () => {
      toast.success('Password updated. Sign in again with your new password.')
      clearSession()
      navigate('/login', { replace: true })
    },
    onError: (error) => notifyError(getMessage(error)),
  })
  return (
    <div className={`auth-layout auth-layout-compact ${roleClass}`}>
      <section className="auth-panel">
        {mustChangePassword
          ? <span className="brand auth-brand"><span className="brand-mark"><Droplets size={21} /></span><span><b>Cagnar Farm</b></span></span>
          : <Link to="/" className="brand auth-brand"><span className="brand-mark"><Droplets size={21} /></span><span><b>Cagnar Farm</b></span></Link>}
        <div className="auth-content">
          <h1>{mustChangePassword ? 'Set a new password' : 'Change your password'}</h1>
          {mustChangePassword && <p className="auth-lede">Replace your temporary password to continue.</p>}
          {mustChangePassword && <div className="notice notice-warning"><AlertCircle size={17} /><div><strong>Temporary password in use</strong><p>Your administrator gave you this password. Change it now and do not share it.</p></div></div>}
          <form className="form-stack" onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
            <Field label="Current password" error={errors.currentPassword?.message}><PasswordInput autoComplete="current-password" {...register('currentPassword')} /></Field>
            <Field label="New password" hint="At least 8 characters; maximum 72 UTF-8 bytes." error={errors.newPassword?.message}><PasswordInput autoComplete="new-password" {...register('newPassword')} /></Field>
            <Field label="Confirm new password" error={errors.confirmPassword?.message}><PasswordInput autoComplete="new-password" {...register('confirmPassword')} /></Field>
            <button className="button button-primary button-full" disabled={mutation.isPending}>{mutation.isPending ? <><LoaderCircle size={16} className="spin" /> Saving password</> : <>Update password <ArrowRight size={16} /></>}</button>
          </form>
        </div>
        <div className="auth-footer"><span>© {new Date().getFullYear()} Cagnar Farm. All rights reserved.</span></div>
      </section>
    </div>
  )
}
