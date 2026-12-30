"use client";

import { useEffect, useRef } from "react";

// Zibal trust seal (نشان اعتماد زیبال) for the footer.
//
// The snippet Zibal gives is a <script> that draws the seal where the script
// sits, inside <div id="zibal">. next/script would move the tag to the end of
// <body>, away from that div. So the script tag is created inside the div on
// mount instead; the seal then always lands in the div, and it comes back when
// the footer is mounted again.
//
// Keep SEAL_ID's script URL, `integrity` and `crossOrigin` exactly as Zibal's
// panel gives them (Developers tab → «نشان اعتماد زیبال»): with them the
// browser runs only Zibal's untouched script. If Zibal ever publishes a new
// version of the script, the hash changes, the browser silently refuses the
// old one and the seal disappears — copy the new `integrity` from the panel.
//
// The seal is valid only on the website registered for the gateway, so it
// stays empty on localhost.
//
// zibal.ir must be allowed in `script-src` of the Content-Security-Policy in
// next.config.ts (images from https: are already allowed there).
const SEAL_ID = "rslXZm-UQm9OkeClX_PZOg";
const INTEGRITY =
  "sha384-jXlaiy/Bsd7yaQjn3w/hIjhgGbG6mfLE0aGbMpoIhJHqO/wcm70+ZPHftRioLPF9";

export function ZibalTrustSeal({
  sealId = SEAL_ID,
  theme = "light",
  className,
}: {
  sealId?: string;
  /** "dark" asks Zibal for the dark-mode artwork (`&theme=dark`). */
  theme?: "light" | "dark";
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // React runs effects twice in development; one script is enough.
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !box.current) return;
    started.current = true;
    const script = document.createElement("script");
    script.src =
      `https://zibal.ir/trust/scripts/zibal-trust-v5.js?id=${encodeURIComponent(sealId)}` +
      (theme === "dark" ? "&theme=dark" : "");
    script.integrity = INTEGRITY;
    script.crossOrigin = "anonymous";
    script.type = "text/javascript";
    box.current.appendChild(script);
  }, [sealId, theme]);

  return <div id="zibal" ref={box} className={className} />;
}
