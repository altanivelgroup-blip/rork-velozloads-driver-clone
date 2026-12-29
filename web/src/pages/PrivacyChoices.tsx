import { Page, Section, supportEmail } from "./Site";

export default function PrivacyChoices() {
  return (
    <Page
      kicker="Privacy choices"
      title="Access, export, and deletion."
      lede="Use the in-app control when it covers the request. Email the publisher when a record lives with the carrier."
    >
      <Section title="Delete the account">
        <p>In the app, open Profile and tap Delete account. Confirm Delete. That permanently removes the VelozOS sign-in and the driver profile document. It cannot be undone.</p>
      </Section>
      <Section title="Access or export">
        <p>Email <a className="font-semibold text-[#22d3ee]" href={`mailto:${supportEmail}?subject=Velozloads%20Driver%20data%20request`}>{supportEmail}</a> from the account email. Say whether you want a copy of the driver profile, assigned shipments, messages, or emergency requests. The publisher may need to confirm that the mailbox matches the account.</p>
      </Section>
      <Section title="Operational records">
        <p>Shipment, message, and emergency documents may be kept as carrier records after the sign-in is deleted. Ask in the same email if you want those deleted or limited. The publisher will say what it can remove and what a carrier must keep.</p>
      </Section>
      <Section title="Permissions and marketing">
        <p>The app does not send marketing email and does not use an advertising or cross-app tracking SDK, so there is no ad-tracking opt-out inside the app. Camera and photo-library access can be revoked in iOS Settings, under Velozloads.</p>
      </Section>
    </Page>
  );
}
