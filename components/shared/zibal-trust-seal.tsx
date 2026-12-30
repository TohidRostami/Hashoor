"use client";

import { useEffect, useRef } from "react";

// Zibal trust seal (نشان اعتماد زیبال) for the footer.
//
// The snippet Zibal gives is a <script> that draws the seal where the script
// sits, inside <div id="zibal">. Here the script tag is created inside that div
// on mount, so the seal always lands in the div, however Zibal's script looks
// for its place, and it comes back when the footer is mounted again.
//
// Keep `integrity` and `crossOrigin` exactly as Zibal gives them: with them the
// browser runs only Zibal's untouched script. The seal is valid only on the
// website registered for the gateway, so it stays empty on localhost.
//
// zibal.ir is allowed in the Content-Security-Policy in next.config.ts.
const SEAL_ID = "rslXZm-UQm9OkeClX_PZOg";
const INTEGRITY =
  "sha384-jXlaiy/Bsd7yaQjn3w/hIjhgGbG6mfLE0aGbMpoIhJHqO/wcm70+ZPHftRioLPF9";

export function ZibalTrustSeal({
  sealId = SEAL_ID,
  className,
}: {
  sealId?: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // React runs effects twice in development; one script is enough.
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !box.current) return;
    started.current = true;
    const script = document.createElement("script");
    script.src = `https://zibal.ir/trust/scripts/zibal-trust-v5.js?id=${encodeURIComponent(sealId)}`;
    script.integrity = INTEGRITY;
    script.crossOrigin = "anonymous";
    script.type = "text/javascript";
    box.current.appendChild(script);
  }, [sealId]);

  return <div id="zibal" ref={box} className={className} />;
}
