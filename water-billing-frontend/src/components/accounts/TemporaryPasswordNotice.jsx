import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'

const scrollToNotice = (node) => node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })

export function TemporaryPasswordNotice({ issued, onDismiss }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(issued.password)
      toast.success('Password copied.')
    } catch {
      toast.error('Could not copy. Select the password and copy it manually.')
    }
  }

  return <div className="notice notice-success" ref={scrollToNotice} role="status">
    <Check size={17} />
    <div>
      <strong>{issued.title}</strong>
      <p>Temporary password for {issued.account}:</p>
      <p><code style={{ fontSize: '1rem', userSelect: 'all', overflowWrap: 'anywhere' }}>{issued.password}</code></p>
      <p>It is shown only now. Share it through a trusted channel. The user must change it at first sign-in.</p>
      <p>
        <button type="button" className="button button-small button-primary" onClick={copy}><Copy size={14} /> Copy password</button>{' '}
        <button type="button" className="button button-small button-secondary" onClick={onDismiss}>Done</button>
      </p>
    </div>
  </div>
}
