import FocuraShell from "../shell.js";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Akses Admin | Focura",
  description: "Halaman masuk khusus Admin Focura.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <FocuraShell adminLogin />;
}
