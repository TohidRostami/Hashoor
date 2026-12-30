import Link from "next/link";
import { ShieldCheck, Truck, RotateCcw } from "lucide-react";
import { FaInstagram, FaTelegram } from "react-icons/fa";
import { Logo, WhiteLogo } from "@/components/shared/logo";
import { Separator } from "@/components/ui/separator";
import { siteConfig } from "@/lib/content";
import { toPersianDigits } from "@/lib/format";
import { getCategories } from "@/lib/queries/products";
import { EnamadSeal } from "../shared/enamad-seal";
import { ZibalTrustSeal } from "../shared/zibal-trust-seal";

const trustItems = [
  { icon: Truck, label: "ارسال به سراسر ایران" },
  { icon: RotateCcw, label: "۷ روز ضمانت بازگشت" },
  { icon: ShieldCheck, label: "پرداخت امن" },
];

export async function SiteFooter() {
  // Category links in the footer give every page a plain, crawlable path to
  // the category pages (the header's category menu only renders its links
  // once it is opened). A database hiccup must not take the footer down.
  const categories = await getCategories().catch(() => []);

  return (
    <footer className="m-4 rounded-3xl bg-[#B59E7D] shadow-lg">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 gap-10 py-12 md:grid-cols-4 lg:grid-cols-6">
          <div className="col-span-2 flex flex-col items-start gap-4">
            <WhiteLogo />
            <p className="max-w-xs text-sm leading-7 text-white">
              {siteConfig.site.shortDescription}
            </p>
            <div className="flex items-center gap-4 pt-1 text-sm">
              <Link
                href={siteConfig.social.instagram}
                aria-label={`اینستاگرام ${siteConfig.site.name}`}
                rel="me noopener"
                className="text-white underline-offset-4 transition-colors hover:text-foreground hover:underline"
              >
                <FaInstagram size={30} />
              </Link>
              <Link
                href={siteConfig.social.telegram}
                aria-label={`تلگرام ${siteConfig.site.name}`}
                rel="me noopener"
                className="text-white underline-offset-4 transition-colors hover:text-foreground hover:underline"
              >
                <FaTelegram size={30} />
              </Link>
              <EnamadSeal />
              <ZibalTrustSeal className="[&_img]:h-auto! [&_img]:max-w-[110px]!" />
            </div>
          </div>

          {siteConfig.nav.footerColumns.map((col) => (
            <div key={col.title} className="flex flex-col gap-3">
              <h3 className="text-sm font-bold text-white">{col.title}</h3>
              <ul className="flex flex-col gap-2.5">
                {col.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-sm text-white transition-colors hover:text-accent"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          {categories.length > 0 && (
            <div className="flex flex-col gap-3">
              <h3 className="text-sm font-bold text-white">دسته‌بندی‌ها</h3>
              <ul className="flex flex-col gap-2.5">
                {categories.map((c) => (
                  <li key={c.slug}>
                    <Link
                      href={`/products/category/${c.slug}`}
                      className="text-sm text-white transition-colors hover:text-accent"
                    >
                      {c.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <Separator />

        <div className="flex flex-col-reverse items-center justify-between gap-4 py-6 text-xs text-white sm:flex-row">
          <p className="text-start">
            © <span>{toPersianDigits(new Date().getFullYear())}</span>{" "}
            {siteConfig.site.nameLatin}. تمام حقوق محفوظ است.
          </p>
        </div>
      </div>
    </footer>
  );
}
