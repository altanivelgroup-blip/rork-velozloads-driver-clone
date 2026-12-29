import { Page, Section, supportEmail } from "./Site";

export default function Terms() {
  return (
    <Page
      kicker="Terms of Use"
      title="Rules for using the driver app."
      lede="Effective October 19, 2026. These terms cover the Velozloads Driver iOS app. They are not a carrier agreement, bill of lading, or legal advice."
    >
      <Section title="License and accounts">
        <p>The publisher grants a personal, non-exclusive, revocable license to use the app for VelozOS driver work. Keep the email and password private. The account is the driver’s, and activity under it is attributed to that sign-in.</p>
      </Section>
      <Section title="Acceptable use">
        <p>Do not use the app to impersonate another driver, accept a load you cannot run, send abusive messages, or interfere with another driver’s shipment. Dispatch messages and SOS reports must describe the real operational situation.</p>
        <p>Messages are user-created operational content. The driver keeps ownership of the text they write and gives the carrier permission to use it to run the shipment and respond to emergencies.</p>
      </Section>
      <Section title="No in-app digital purchases">
        <p>The iOS app does not sell subscriptions, credits, or other digital goods. Wallet totals are shipment payout figures supplied with assigned trips. They are not an App Store charge and they are not a promise of payment by themselves.</p>
      </Section>
      <Section title="Service limits">
        <p>Loads, trips, weather, and messages depend on VelozOS and third-party services. A published load can disappear, a network call can fail, and weather is a forecast, not a route clearance. The app does not verify a CDL, a carrier authority, or a government record.</p>
        <p>The app can be changed, suspended, or ended. An account can be signed out, and Delete account in Profile ends the Firebase sign-in.</p>
      </Section>
      <Section title="Disclaimer">
        <p>The app is provided as available for operational use. To the extent the law allows, the publisher is not liable for missed loads, route choices, weather, or payout disputes that are outside the app. A governing-law clause is not stated here because one has not been supplied.</p>
        <p>Questions: <a className="font-semibold text-[#22d3ee]" href={`mailto:${supportEmail}`}>{supportEmail}</a>.</p>
      </Section>
    </Page>
  );
}
