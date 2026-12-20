"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Mark } from "./Mark";

const LINKS = [
  { href: "/#capabilities", label: "Capabilities" },
  { href: "/#together", label: "How it fits" },
  { href: "/pricing", label: "Pricing" },
  { href: "/sign-in", label: "Sign in" },
];

export function PublicNav() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {open ? <button className="site-scrim" type="button" aria-label="Close menu" onClick={() => setOpen(false)} /> : null}
      <header className="site-header">
        <Link href="/" className="brand" onClick={() => setOpen(false)}>
          <Mark />
          <div>
            <strong>Gildline</strong>
            <span>Private workshop</span>
          </div>
        </Link>
        <button
          className="site-menu"
          type="button"
          aria-expanded={open}
          aria-controls="site-nav"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Close" : "Menu"}
        </button>
        <nav id="site-nav" className={open ? "site-nav open" : "site-nav"}>
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>
              {link.label}
            </Link>
          ))}
          <Link className="btn" href="/sign-up" onClick={() => setOpen(false)}>
            Start the trial
          </Link>
        </nav>
      </header>
    </>
  );
}
