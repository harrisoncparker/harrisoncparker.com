import type { Metadata } from "next";
import SimpleMaleView from "../SimpleMaleView";

export const metadata: Metadata = { title: "Base male", description: "Stylised low-poly base male, one mesh" };

export default function Page() {
  return <SimpleMaleView />;
}
