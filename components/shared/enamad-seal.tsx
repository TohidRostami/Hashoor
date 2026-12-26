// eNamad (اینماد) trust seal.
//
// Deliberately a plain <img>, NOT next/image: the seal must be requested
// by the visitor's browser straight from trustseal.enamad.ir, with the
// referrer-policy below, so eNamad can verify the request comes from the
// registered domain. next/image would fetch it server-side through
// /_next/image and break that check.
//
// Also deliberately no rel="noreferrer": that would strip the referrer
// when the seal is clicked, which the eNamad verification page relies on.
const ENAMAD_ID = "8049838";
const ENAMAD_CODE = "gLppNxJ0t4QEfzQgxTiyTJUxHy3lVLGQ";
const ENAMAD_URL = `https://trustseal.enamad.ir/?id=${ENAMAD_ID}&Code=${ENAMAD_CODE}`;
const ENAMAD_IMAGE = "/enamad.png";

export function EnamadSeal() {
  return (
    <a referrerPolicy="origin" target="_blank" href={ENAMAD_URL}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={ENAMAD_IMAGE}
        alt="enamad"
        loading="lazy"
        decoding="async"
        style={{ cursor: "pointer" }}
        {...{ code: ENAMAD_CODE }}
      />
    </a>
  );
}
