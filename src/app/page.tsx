import Link from "next/link";

const routes = [
  { href: "/admin/cafes", label: "Admin — Cafes" },
  { href: "/admin/square", label: "Admin — Square Terminal" },
  { href: "/admin/checkout", label: "Admin — Checkout cup scan" },
  { href: "/admin/stripe", label: "Admin — Stripe Connect" },
  { href: "/admin/cups", label: "Admin — Cups & NFC tags" },
  { href: "/admin/daily-activity", label: "Admin — Daily POS activity" },
  { href: "/admin/settlements", label: "Admin — Settlements" },
  { href: "/admin/ledger", label: "Admin — Ledger" },
  { href: "/admin/exceptions", label: "Admin — Exceptions" },
  { href: "/cup/demo-cup-001", label: "Cup NFC scan (demo — routes by status)" },
  { href: "/checkout/demo-cup-001", label: "Checkout (direct URL)" },
  { href: "/return/demo-cup-001", label: "Return (direct URL)" },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-full max-w-lg flex-col gap-6 p-8">
      <div>
        <h1 className="text-2xl font-semibold">Retrocycle POC</h1>
        <p className="mt-2 text-zinc-600">
          Reusable cup deposits for cafes. Barista taps the cup NFC tag on a cafe phone — one URL routes
          to checkout or return. Square Terminal for payment; deposit refunds to the customer&apos;s
          original card.
        </p>
      </div>
      <nav className="flex flex-col gap-2">
        {routes.map((route) => (
          <Link
            key={route.href}
            href={route.href}
            className="rounded-md border border-zinc-200 px-4 py-2 hover:bg-zinc-50"
          >
            {route.label}
          </Link>
        ))}
      </nav>
    </main>
  );
}
