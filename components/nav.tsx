import Link from "next/link";

const LINKS = [
  { href: "/", label: "overview" },
  { href: "/receipts", label: "receipts" },
  { href: "/docs", label: "docs" },
];

export default function Nav({ current }: { current: string }) {
  return (
    <header className="border-b border-border">
      <nav className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
        <Link href="/" className="display flex items-center gap-2.5 text-base tracking-tight">
          stellar<span className="text-violet">402</span>
          <span className="label hidden !text-[0.625rem] sm:inline">testnet</span>
        </Link>

        <div className="flex items-center gap-5">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={current === link.href ? "page" : undefined}
              className={
                current === link.href
                  ? "text-fg"
                  : "text-muted-soft transition-colors hover:text-muted"
              }
            >
              {link.label}
            </Link>
          ))}
          <a
            href="https://github.com/OkeyAmy/stellar402"
            target="_blank"
            rel="noreferrer"
            className="text-muted-soft transition-colors hover:text-muted"
          >
            source
          </a>
        </div>
      </nav>
    </header>
  );
}
