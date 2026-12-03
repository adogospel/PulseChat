import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"

const policies = {
  privacy: {
    title: "Privacy policy",
    sections: [
      ["Account and usage data", "PulseChat stores your username, public contact code, profile preferences, session records, conversations, messages and moderation activity. A password account also has an email address and a password hash. A pseudonymous account uses a recovery key and does not require an email address. A pseudonym offers limited privacy. The service can still process account and connection data."],
      ["Messages and reports", "Messages are stored on the server and are available to the conversation’s members. HTTPS protects connections in transit. PulseChat does not provide end-to-end encryption. Reviewers can view the evidence attached to a specific report, and evidence views are audited."],
      ["Sessions and recovery", "Your browser keeps a session cookie. Guest sessions can remain active until revoked. The browser can remove the cookie. Keep your recovery key somewhere private. Losing the key and all active sessions can mean losing access permanently."],
      ["Retention and deletion", "Profiles and shared messages stay in the service while needed for messaging. A completed erasure request removes credentials and profile identifiers. Recipients can still see messages already shared and the records needed for safety review can remain. Security events expire after 30 days and staff audit events after 180 days. Backup copies follow the operator’s backup schedule."],
      ["PulseTemp and PulseLink", "Both participants approve temporary chat terms. Scheduled closing keeps shared history. PulseTemp hides chat content at its deadline and removes it from the live database in batches. Reported content and descriptions can be retained by authorized staff for 90 days. Copies made outside the app and encrypted backups follow their own retention periods. Clearing history for yourself applies to your own account. PulseLink invitations are single-use and expire within seven days."],
      ["PulsePush and adoption", "Enabling device notifications sends generic alerts through your browser’s push service. Push alerts omit your name and message text. Adoption statistics are voluntary and use daily activity records for up to 35 days plus the daily cutoff. To remove these activity records, switch participation off in your profile."],
      ["Privacy choices", "Use Settings to change discoverability and presence visibility, block another identity, or request access to your data or erasure. Contact support if you cannot sign in."],
    ],
  },
  terms: {
    title: "Terms of use",
    sections: [
      ["Controlled beta", "PulseChat is a beta messaging service. Features, access and availability can change while the service is tested. Keep your credentials and recovery key private."],
      ["Use of the service", "Use PulseChat for lawful communication and follow the community guidelines. Protect the privacy of others and report issues through the reporting tools or the support contact."],
      ["Moderation and appeals", "Staff may issue warnings, restrict new contacts and sending, suspend a session or ban an identity after review. Contact support to contest an action or request clarification."],
    ],
  },
  community: {
    title: "Community guidelines",
    sections: [
      ["Respect others", "Respect someone’s decision to decline a request or block contact. Harassment, threats, impersonation and unsolicited mass messaging violate these guidelines."],
      ["Report issues", "Use the report action on the profile, request or message that concerns you. Reports include the selected evidence and are reviewed privately. A report count alone does not trigger a permanent ban."],
      ["Appeal a decision", "Request a review in Settings or through the support contact. Share your PulseID and the circumstances, and leave out passwords, recovery keys and authentication codes."],
    ],
  },
} as const

type Policy = keyof typeof policies

export function PolicyPage({ policy }: { policy: Policy | "contact" }) {
  const contact = useQuery({
    queryKey: ["public-support"], enabled: policy === "contact",
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/v1/data/contact", { signal, cache: "no-store" })
      if (!response.ok) throw new Error("Support information is temporarily unavailable.")
      return response.json() as Promise<{ email: string | null }>
    },
  })
  const page = policy === "contact" ? null : policies[policy]
  return <main className="mx-auto grid max-w-3xl gap-6 px-5 py-10 sm:px-8">
    <Link to="/" className="justify-self-start text-sm text-brand underline">PulseChat</Link>
    <h1 className="text-3xl font-semibold tracking-tight">{page?.title ?? "Contact and reporting"}</h1>
    {page && <p className="text-sm text-muted-foreground">Beta draft for review before commercial launch.</p>}
    {page ? page.sections.map(([heading, content]) => <section key={heading} className="grid gap-2">
      <h2 className="text-lg font-semibold">{heading}</h2>
      <p className="leading-relaxed text-muted-foreground">{content}</p>
    </section>) : <section className="grid gap-4 leading-relaxed text-muted-foreground">
      <p>Report a message, profile or contact request directly in PulseChat. Use <Link to="/settings" className="text-brand underline">Settings</Link> for personal data requests and appeals if you can sign in.</p>
      {contact.isPending && <p role="status">Loading support information…</p>}
      {contact.isError && <p role="alert">Support information is temporarily unavailable.</p>}
      {contact.data && (contact.data.email
        ? <p>For an account problem or a moderation appeal, email <a className="text-brand underline" href={`mailto:${contact.data.email}`}>{contact.data.email}</a>. Include your PulseID or username and a short description. Keep your credentials and recovery key private.</p>
        : <p>The beta operator has yet to configure a support email address.</p>)}
    </section>}
    <nav aria-label="Policies" className="mt-4 flex flex-wrap gap-4 border-t border-border pt-5 text-sm text-brand">
      <Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/community">Community guidelines</Link><Link to="/support">Contact</Link>
    </nav>
  </main>
}
