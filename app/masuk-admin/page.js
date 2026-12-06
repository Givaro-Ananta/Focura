import FocuraShell from "../shell.js";

export const metadata = {
  title: "Akses Admin Central | Focura",
  description: "Halaman masuk khusus Admin Central Focura.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <FocuraShell adminLogin />;
}
