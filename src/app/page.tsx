import type { Metadata } from "next";
import StationHero from "@/components/hero/station/StationHero";
import OrgBand from "@/components/OrgBand";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import About from "@/components/sections/About";
import Books from "@/components/sections/Books";
import Contact from "@/components/sections/Contact";
import Resources from "@/components/sections/Resources";
import Services from "@/components/sections/Services";
import TrackRecord from "@/components/sections/TrackRecord";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <StationHero />
        <OrgBand />
        <Services />
        <TrackRecord />
        <About />
        <Books />
        <Resources />
        <Contact />
      </main>
      <SiteFooter />
    </>
  );
}
