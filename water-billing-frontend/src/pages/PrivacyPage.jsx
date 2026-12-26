import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

export function PrivacyPage() {
  return (
    <main className="privacy-page">
      <header className="privacy-header">
        <Link to="/login" className="privacy-brand">
          <img src="/cagnar-farm.svg" alt="" />
          <b>Cagnar Farm</b>
        </Link>
        <Link to="/login" className="text-link"><ArrowLeft size={15} /> Sign in</Link>
      </header>
      <article className="privacy-content">
        <h1>Privacy policy</h1>
        <p>This notice explains how Cagnar Farm’s water billing portal uses personal information for consumer accounts, meter readings, billing, payments, and utility messages.</p>
        <p>The utility administrator managing the Cagnar Farm Water Utility portal handles privacy requests. Contact details are listed below.</p>

        <section>
          <h2>Information the portal uses</h2>
          <ul>
            <li><b>Account details:</b> name, phone number, account number, service location, and account role.</li>
            <li><b>Sign-in and security:</b> a password hash, password-reset status, and a sign-in token and basic account details held in your browser session while you are signed in. The portal does not need your plain-text password after it has been checked.</li>
            <li><b>Meter and billing records:</b> previous and current meter readings, units used, reading date, reader account, billing period, invoice amount, adjustments, due date, balance, and payment status.</li>
            <li><b>Payment records:</b> amount, date, method, reference or receipt, account and invoice links, reconciliation status, and any reversal reason. When M-Pesa is enabled, the payment phone number and transaction identifiers are also processed.</li>
            <li><b>Utility messages:</b> phone number, message content, delivery status, and related campaign or opt-out details when SMS messaging is enabled.</li>
            <li><b>Information provided by the utility:</b> administrators may create accounts or import customer records to operate the service.</li>
          </ul>
        </section>

        <section>
          <h2>Why it is used</h2>
          <p>Information is used where needed to provide and manage your water service, keep required business and financial records, protect the portal, or carry out a use you have agreed to. The utility administrator can explain the applicable legal basis for a particular use. If required account information is missing or incorrect, the utility may be unable to set up or manage your account or contact you about it.</p>
          <ul>
            <li>To create and manage accounts, verify sign-ins, and provide role-appropriate access.</li>
            <li>To record meter readings and prepare, display, and correct water bills.</li>
            <li>To record payments, reconcile transactions, maintain account balances, and investigate disputes or reversals.</li>
            <li>To send service notices and account messages when messaging is enabled.</li>
            <li>To protect accounts, maintain service records, and meet applicable legal and accounting obligations.</li>
          </ul>
        </section>

        <section>
          <h2>Who can receive information</h2>
          <p>Authorized utility administrators and meter readers can access information needed for their assigned work. Consumers can access their own account and billing information.</p>
          <p>If enabled, M-Pesa payment requests are sent to Safaricom’s Daraja service, and SMS messages are sent through Africa’s Talking. Those services receive the information needed to process the requested transaction or message. Service hosting, database, or other operational providers may also process information to run the portal. Information may be disclosed where required by law or to resolve a security, payment, or service issue.</p>
          <p>The portal does not use customer information for advertising.</p>
        </section>

        <section>
          <h2>Storage and security</h2>
          <p>Passwords are stored as hashes rather than readable passwords. Access is limited by account role, and sign-in sessions expire. No online service can guarantee absolute security; contact the utility administrator promptly if you suspect someone has accessed your account.</p>
          <p>Depending on provider infrastructure, information may be processed outside Kenya. Ask the utility administrator which providers are currently used and what safeguards apply to any international transfer.</p>
        </section>

        <section>
          <h2>How long records are kept</h2>
          <p>Account, meter, billing, payment, and message records are kept as needed to operate the utility, maintain financial records, handle disputes, and meet legal requirements. The retention period depends on the type of record and applicable requirements. Ask the utility administrator about a specific record or deletion request; some records may need to be retained even after an account is closed.</p>
        </section>

        <section>
          <h2>Your choices and requests</h2>
          <p>You may ask the utility administrator to access or correct your personal information, or to consider a request to delete, restrict, or object to its use. Some requests may be limited by billing, legal, or service-record requirements. Where processing relies on consent, you may ask to withdraw it; this does not undo processing that already took place.</p>
          <p>To make a request or raise a privacy concern, contact your utility administrator at <a href="tel:+254732579238">+254 732 579 238</a>. You may also contact Kenya’s Office of the Data Protection Commissioner at <a href="https://www.odpc.go.ke/" target="_blank" rel="noreferrer">odpc.go.ke</a>.</p>
        </section>

        <section>
          <h2>Changes to this notice</h2>
          <p>This notice may be updated when the portal or its data practices change. The utility administrator can provide the current version and explain how a change affects your information.</p>
        </section>
      </article>
    </main>
  )
}
