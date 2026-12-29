import { Link } from "react-router-dom";
import { Page, Section } from "./Site";

export default function Index() {
  return (
    <Page
      kicker="Driver command"
      title="The board for published loads and assigned trips."
      lede="Velozloads Driver is the iPhone app professional drivers use to accept VelozOS loads, run assigned trips, scan shipment evidence, and reach dispatch."
    >
      <Section title="What the app does">
        <p>Drivers sign in, review published marketplace loads, accept a shipment, and follow the assigned trip. The app also covers inspection notes, documents, maintenance, corridor weather, VIN checks, dispatch messages, and an SOS command.</p>
        <p>English and Spanish are built in. Account deletion is in Profile.</p>
      </Section>
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          ["/support", "Support", "Help with sign-in, trips, and account deletion."],
          ["/privacy", "Privacy Policy", "What the app collects and who processes it."],
          ["/terms", "Terms of Use", "The license and rules for using the driver app."],
          ["/privacy-choices", "Privacy choices", "Access, export, and deletion requests."],
        ].map(([href, title, copy]) => (
          <Link key={href} to={href} className="rounded-3xl border border-white/10 bg-[#07101d] p-5 hover:border-[#22d3ee]/50">
            <h2 className="text-lg font-black text-white">{title}</h2>
            <p className="mt-2 text-[#8fa3c3]">{copy}</p>
          </Link>
        ))}
      </div>
      <p className="text-sm text-[#8fa3c3]">These pages support App Store publishing, account help, privacy requests, and product support. They are not legal advice.</p>
    </Page>
  );
}
