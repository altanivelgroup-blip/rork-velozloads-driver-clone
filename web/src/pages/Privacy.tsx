import { Link } from "react-router-dom";
import { Page, Section, supportEmail } from "./Site";

export default function Privacy() {
  return (
    <Page
      kicker="Privacy Policy"
      title="What Velozloads Driver handles."
      lede="Effective October 19, 2026. This policy describes the iOS app as it is built. It is not a government, FMCSA, or DMV verification notice."
    >
      <Section title="Who operates the app">
        <p>Velozloads Driver is published for VelozOS driver operations. Contact <a className="font-semibold text-[#22d3ee]" href={`mailto:${supportEmail}`}>{supportEmail}</a>.</p>
      </Section>
      <Section title="Account and profile">
        <p>Sign-in uses email and password through Google Firebase Authentication. Signup can store a display name, CDL status, transport type, carrier type, and truck and trailer counts on the driver profile in Cloud Firestore. A phone number is shown only if it is already on that profile.</p>
        <p>The app uses the signed-in driver identity to load published marketplace offers and shipments assigned to that driver.</p>
      </Section>
      <Section title="Operational records">
        <p>The app reads and writes shipment, emergency, maintenance, and conversation records that belong to the signed-in driver. SOS creates an emergency request and a timeline note. Messages are sent only in threads the driver already belongs to.</p>
        <p>Inspection notes and the payout-method nickname are stored on the device. The app states that bank numbers are not stored on the iPhone. Captured scanner photos are saved to the photo library only when the driver taps Save, and that screen says they are not uploaded to HQ.</p>
      </Section>
      <Section title="Permissions">
        <p>Camera: scan bills of lading, VINs, and shipment evidence. Photo library add: save a captured photo when the driver chooses Save. The app does not request location, microphone, contacts, health, or notification permission. Navigate opens Apple Maps with the shipment city and state. Corridor weather is requested from Open-Meteo using coordinates already on the trip, not from the phone’s GPS.</p>
      </Section>
      <Section title="Processors">
        <p>Google Firebase Authentication and Cloud Firestore, in the veloz-os project, store the account and operational documents. Accepting a load calls a Google Cloud function for that project. Open-Meteo provides the weather forecast. Apple provides the App Store, Maps handoff, and on-device photo library.</p>
        <p>The iOS app does not include an advertising or cross-app tracking SDK. It does not sell personal information.</p>
      </Section>
      <Section title="Retention, deletion, and children">
        <p>Delete account in Profile removes the Firebase sign-in and the driver and user profile documents. Shipment, message, and emergency records may remain with the carrier as operational records until a separate request is completed. Use <Link className="font-semibold text-[#22d3ee]" to="/privacy-choices">Privacy choices</Link> for access, export, or that request.</p>
        <p>The app is for professional drivers. It is not directed to children under 13, and it does not knowingly create child accounts.</p>
        <p>Firebase and Open-Meteo may process data outside the country where the driver is using the phone.</p>
      </Section>
      <Section title="Changes">
        <p>If this policy changes, the effective date on this page will change. Continued use of the app after that date means the updated policy applies to new use.</p>
      </Section>
    </Page>
  );
}
