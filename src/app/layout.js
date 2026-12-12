import "../styles/style.css";

export const metadata = {
  title: "Focura - Ruang Fokus",
  description: "Ruang belajar dan layanan bimbingan konseling Focura.",
  icons: { icon: "/assets/svg/logo-focura.svg" },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [{ media: "(max-width: 767px)", color: "#ffffff" }],
};

export default function RootLayout({ children }) {
  return <html lang="id" suppressHydrationWarning><body>{children}</body></html>;
}
