import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Modal } from '../ui/index.jsx'

export function TemporaryPasswordNotice({ issued, onDismiss }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(issued.password)
      toast.success('Password copied.')
    } catch {
      toast.error('Could not copy. Select the password and copy it manually.')
    }
  }

  return <Modal title={issued.title} onClose={onDismiss}>
    <div className="notice notice-success" role="status">
      <Check size={17} />
      <div>
        <p>Temporary password for {issued.account}:</p>
        <p><code style={{ fontSize: '1rem', userSelect: 'all', overflowWrap: 'anywhere' }}>{issued.password}</code></p>
        {issued.passwordNote && <p>{issued.passwordNote}</p>}
        <p>It is shown only now. Share it through a trusted channel. The user must change it at first sign-in.</p>
        <p>
          <button type="button" className="button button-small button-primary" onClick={copy}><Copy size={14} /> Copy password</button>{' '}
          <button type="button" className="button button-small button-secondary" onClick={onDismiss}>Close</button>
        </p>
      </div>
    </div>
  </Modal>
}
