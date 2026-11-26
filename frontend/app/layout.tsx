import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CHHAYA | Scenario Simulation",
  description: "Synthetic geospatial scenario simulation and analysis.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
