"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Mark } from "./Mark";
import { SignOutButton } from "./SignOutButton";

const GROUPS = [
  {
    label: "Workshop",
    links: [
      { href: "/", label: "Bench" },
      { href: "/projects", label: "Projects" },
      { href: "/reviews", label: "Reviews" },
    ],
  },
  {
    label: "Code",
    links: [
      { href: "/repos", label: "Repositories" },
      { href: "/runs", label: "Runs" },
      { href: "/timeline", label: "Timeline" },
      { href: "/releases", label: "Releases" },
      { href: "/packages", label: "Packages" },
      { href: "/sites", label: "Sites" },
    ],
  },
  {
    label: "Observe",
    links: [
      { href: "/watch", label: "Watch" },
      { href: "/boards", label: "Boards" },
      { href: "/explore", label: "Explore" },
      { href: "/agents", label: "Agents" },
      { href: "/traces", label: "Traces" },
      { href: "/sources", label: "Sources" },
      { href: "/monitors", label: "Monitors" },
      { href: "/status", label: "Status" },
      { href: "/logs", label: "Logs" },
      { href: "/alerts", label: "Alerts" },
    ],
  },
  {
    label: "Account",
    links: [
      { href: "/intake", label: "Intake" },
      { href: "/members", label: "Members" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
];

export function AppShell({
  workshopName,
  billingLabel,
  userName,
  children,
}: {
  workshopName: string;
  billingLabel: string;
  userName: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <div className="shell">
      <button className={`scrim ${open ? "open" : ""}`} type="button" aria-label="Close menu" onClick={() => setOpen(false)} />
      <aside className={`rail ${open ? "open" : ""}`}>
        <div className="brand">
          <Mark tone="plain" />
          <div className="gildline" />
          <div>
            <strong>Gildline</strong>
            <span>{workshopName}</span>
          </div>
        </div>
        <nav className="nav">
          {GROUPS.map((group) => (
            <div key={group.label} className="nav-group">
              <p className="nav-label">{group.label}</p>
              {group.links.map((link) => {
                const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
                return (
                  <Link key={link.href} href={link.href} className={active ? "active" : ""} onClick={() => setOpen(false)}>
                    {link.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <p className="rail-foot">
          {userName}
          <br />
          {billingLabel}
        </p>
        <SignOutButton />
      </aside>
      <div className="main">
        <div className="topbar">
          <div className="brand">
            <Mark size={30} />
            <strong>Gildline</strong>
          </div>
          <button className="menu-btn" type="button" onClick={() => setOpen((value) => !value)}>
            {open ? "Close" : "Menu"}
          </button>
        </div>
        <p className="banner trial-banner">{billingLabel}</p>
        {children}
      </div>
    </div>
  );
}
