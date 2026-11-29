import type { Metadata } from "next";
import BaseGallery from "./BaseGallery";

export const metadata: Metadata = { title: "Base body forms", description: "Low-poly base body silhouettes" };

export default function Page() {
  return <BaseGallery />;
}
