import type { Metadata } from "next";
import HumanGallery from "../HumanGallery";

export const metadata: Metadata = { title: "Base human", description: "Parametric low-poly base human, one mesh" };

export default function Page() {
  return <HumanGallery />;
}
