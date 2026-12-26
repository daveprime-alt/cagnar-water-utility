import { Link, useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod/v3'
import { Droplets, LoaderCircle } from 'lucide-react'
import { api } from '../services/api.js'
import { useAuthStore } from '../stores/authStore.js'
import { getMessage } from '../utils/formatters.js'
import { notifyError } from '../utils/notifications.js'
import { PasswordInput } from '../components/ui/index.jsx'

export function LoginPage() {
  const login = useAuthStore((state) => state.login)
  const navigate = useNavigate()
  const schema = z.object({
    phoneNumber: z.string().trim().min(1, 'Enter your phone number'),
    password: z.string().min(1, 'Enter your password'),
  })
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { phoneNumber: '', password: '' },
  })
  const mutation = useMutation({
    mutationFn: (values) => api.login(values),
    onSuccess: (result) => {
      login(result)
      if (result.mustChangePassword) navigate('/change-password', { replace: true })
      else navigate('/', { replace: true })
    },
    onError: (error) => notifyError(getMessage(error)),
  })
  return (
    <main className="login-page">
      <section className="login-panel">
        <Link to="/login" className="login-brand" aria-label="Cagnar Farm sign in">
          <img src="/cagnar-farm.svg" alt="" />
          <b>Cagnar Farm</b>
        </Link>
        <Droplets className="login-watermark" aria-hidden="true" strokeWidth={0.8} />
        <div className="login-content">
          <h1>Sign in</h1>
          <form className="login-form" onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
            <div className="login-field">
              <label htmlFor="login-phone">Phone number</label>
              <input
                id="login-phone"
                autoComplete="username"
                inputMode="tel"
                placeholder="0712 345 678"
                aria-invalid={Boolean(errors.phoneNumber)}
                aria-describedby={errors.phoneNumber ? 'login-phone-error' : undefined}
                className={`login-input${errors.phoneNumber ? ' is-invalid' : ''}`}
                {...register('phoneNumber')}
              />
              {errors.phoneNumber && <p id="login-phone-error" role="alert" className="login-error">{errors.phoneNumber.message}</p>}
            </div>
            <div className="login-field">
              <label htmlFor="login-password">Password</label>
              <PasswordInput
                id="login-password"
                autoComplete="current-password"
                placeholder="Enter your password"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'login-password-error' : undefined}
                className={`login-input${errors.password ? ' is-invalid' : ''}`}
                {...register('password')}
              />
              {errors.password && <p id="login-password-error" role="alert" className="login-error">{errors.password.message}</p>}
            </div>
            <p className="login-account-note">Accounts are created by your utility administrator.</p>
            <button className="button button-primary login-submit" type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? <><LoaderCircle size={17} className="spin" /> Signing in</> : 'Sign in'}
            </button>
          </form>
        </div>
        <footer className="login-footer">
          <span>© {new Date().getFullYear()} Cagnar Farm. All rights reserved.</span>
          <Link to="/privacy">Privacy policy</Link>
          <span>For account assistance, contact +254732579238.</span>
        </footer>
      </section>
    </main>
  )
}
