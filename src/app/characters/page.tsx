import type { Metadata } from "next";
import Generator from "./Generator";

export const metadata: Metadata = {
  title: "Low Poly Character Generator",
  description: "Procedural low-poly sci-fi character generator",
};

export default function Page() {
  return <Generator />;
}
