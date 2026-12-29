import { Link } from "react-router-dom";
import { Page, Section, supportEmail } from "./Site";

export default function Support() {
  return (
    <Page
      kicker="Support"
      title="Get help with Velozloads Driver."
      lede="This page is the support destination for the iOS app. Write to the publisher and include enough detail to find your account."
    >
      <Section title="Contact">
        <p>Email <a className="font-semibold text-[#22d3ee]" href={`mailto:${supportEmail}`}>{supportEmail}</a>.</p>
        <p>Platform: Velozloads Driver for iPhone and iPad, iOS 18 or later. The app talks to the VelozOS Firebase project used by the driver account.</p>
        <p>Include your app version, iPhone or iPad model, iOS version, the email on the account, and a screenshot or the exact error text.</p>
      </Section>
      <Section title="Account and data requests">
        <p>To delete the sign-in account from the app, open Profile and tap Delete account. That removes the Firebase Identity account and the driver profile document.</p>
        <p>For access, export, or deletion of shipment, message, or emergency records the app cannot remove by itself, use <Link className="font-semibold text-[#22d3ee]" to="/privacy-choices">Privacy choices</Link>.</p>
      </Section>
      <Section title="What this app does not bill inside the App Store">
        <p>The iOS app does not sell subscriptions or digital goods. Trip pay shown in Wallet comes from completed assigned shipments, not from an in-app purchase. Bank numbers are not stored on the phone.</p>
      </Section>
    </Page>
  );
}
