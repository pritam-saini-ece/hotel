import { Link } from "react-router-dom";
import { BRAND } from "./brand";
import SiteLayout from "./SiteLayout";

const FAQ = {
  "Getting started": [
    ["What do I need to use it?", "A phone, tablet or computer with internet for the kitchen, and printed QR codes for the tables."],
    ["Do customers need to install an app?", "No. Scanning the QR opens the menu in their phone browser."],
    ["Is there a free trial?", "Yes, 14 days. After that, new orders stop until the subscription is renewed."],
    ["How do I add my menu?", "Open Dashboard, then Menu. Add dishes one by one, or load the sample menu and edit it."],
  ],
  "Orders and tables": [
    ["How does the kitchen know about a new order?", "It appears on the kitchen screen with a notification. Keep the dashboard open."],
    ["What if the internet goes down?", "Orders cannot be sent or received. The screen shows OFFLINE and reconnects by itself. Keep a paper order pad as a backup."],
    ["Can someone order from outside the restaurant?", "Someone who saved a table's link could. Press New QR for that table and print the new code to cancel the old link."],
    ["Can I change the number of tables?", "Yes, from Dashboard, then QR Codes. A table with an unpaid bill cannot be removed."],
  ],
  "Payments": [
    ["Where does the money go?", "Directly to the UPI ID you enter in Settings. We do not collect or hold your customers' money."],
    ["Is a UPI payment confirmed automatically?", "No. Check that the money has arrived in your UPI or bank app before marking the bill as paid."],
    ["Can customers pay in cash?", "Yes. They can choose Cash or At Counter."],
    ["Is GST added?", "Only if you select a GST rate in Settings. Ask your accountant which applies to you."],
  ],
  "Account": [
    ["Can another restaurant see my data?", "No. Each account only has access to its own menu, orders and reports."],
    ["I forgot my password. What now?", "Contact us and we will help. Self-service reset is not available yet."],
  ],
};

export function FaqPage() {
  return (
    <SiteLayout title="FAQ">
      <div className="max-w-3xl mx-auto px-4 py-12">
        <h1 className="text-3xl font-extrabold">Frequently asked questions</h1>
        {Object.entries(FAQ).map(([group, items]) => (
          <section key={group} className="mt-8">
            <h2 className="text-sm font-bold uppercase tracking-wider text-emerald-700 mb-3">{group}</h2>
            {items.map(([q, a]) => (
              <details key={q} className="border-b border-slate-200 py-3">
                <summary className="font-semibold cursor-pointer">{q}</summary>
                <p className="mt-2 text-sm text-slate-600">{a}</p>
              </details>
            ))}
          </section>
        ))}
        <p className="mt-8 text-sm">Still have a question? <Link to="/contact" className="text-emerald-700 font-semibold">Contact us</Link>.</p>
      </div>
    </SiteLayout>
  );
}

function Text({ title, sections }) {
  return (
    <SiteLayout title={title}>
      <div className="max-w-3xl mx-auto px-4 py-12">
        <h1 className="text-3xl font-extrabold">{title}</h1>
        {sections.map(([heading, body]) => (
          <section key={heading} className="mt-6">
            <h2 className="font-bold">{heading}</h2>
            <p className="mt-1 text-slate-600">{body}</p>
          </section>
        ))}
      </div>
    </SiteLayout>
  );
}

export function ContactPage() {
  const { email, whatsapp, city } = BRAND;
  return (
    <SiteLayout title="Contact">
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-3xl font-extrabold">Contact us</h1>
        <p className="text-slate-600">Want a demo, help with setup, or to renew your plan? Get in touch.</p>
        {email && <p><a className="font-semibold text-emerald-700" href={`mailto:${email}`}>{email}</a></p>}
        {whatsapp && <p><a className="inline-block px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold" href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer">Chat on WhatsApp</a></p>}
        {city && <p className="text-slate-500">{city}</p>}
        {!email && !whatsapp && <p className="text-slate-500">Contact details will be added soon.</p>}
      </div>
    </SiteLayout>
  );
}

export const PrivacyPage = () => (
  <Text title="Privacy policy" sections={[
    ["What we store", "Restaurant account details (name, email, a hashed password), settings, menu, orders, payment method chosen, and reviews."],
    ["Customers", "Ordering does not ask for a name, phone number or email. Order notes and review comments are stored as typed."],
    ["Payments", "UPI payments happen in the customer's own UPI app. We do not receive card or bank details."],
    ["Sharing", "We do not sell your data. It is kept with our hosting and database providers to run the service."],
    ["Deletion", "Contact us to delete your restaurant account and its data."],
  ]} />
);

export const TermsPage = () => (
  <Text title="Terms of use" sections={[
    ["The service", `${BRAND.name} provides QR menu, ordering and billing software. The restaurant is responsible for its food, prices, taxes and customer service.`],
    ["Subscription", "A free trial is followed by a paid plan. Online ordering may be paused when a plan expires."],
    ["Payments", "Customers pay the restaurant directly. The restaurant must verify every payment before marking it paid."],
    ["Availability", "We try to keep the service running, but cannot guarantee it is always available. Keep a manual backup for orders."],
    ["Misuse", "Accounts used for unlawful or misleading activity may be suspended."],
  ]} />
);
