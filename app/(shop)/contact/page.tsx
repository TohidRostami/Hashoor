import type { Metadata } from "next";
import { Mail, Phone, MapPin, Clock, Navigation, CircleUserRound } from "lucide-react";
import { siteConfig } from "@/lib/content";
import { FaInstagram, FaTelegram, FaWhatsapp } from "react-icons/fa";
const { social } = siteConfig;
export const metadata: Metadata = {
  title: "تماس با ما",
  description: `راه‌های ارتباط با فروشگاه ${siteConfig.site.name}.`,
};

const ROWS = [
  {
    icon: Phone,
    label: "تلفن",
    value: siteConfig.contact.phone,
    href: `tel:${siteConfig.contact.phone}`,
  },
  {
    icon: Mail,
    label: "ایمیل",
    value: siteConfig.contact.email,
    href: `mailto:${siteConfig.contact.email}`,
  },
  { icon: MapPin, label: "آدرس", value: siteConfig.contact.address },
  {
    icon: Navigation,
    label: "لوکیشن حضوری فروشگاه",
    value: "مشاهده مسیر روی نقشه",
    href: siteConfig.contact.mapUrl,
    external: true,
  },
  {
    icon: Clock,
    label: "ساعات پاسخ‌گویی",
    value: siteConfig.contact.workingHours,
  },
];

 const socialLinks = [
    { href: social.instagram, label: "اینستاگرام", Icon: FaInstagram },
    { href: social.telegram, label: "تلگرام", Icon: FaTelegram },
    { href: social.whatsapp, label: "تلگرام", Icon: FaWhatsapp },
  ].filter((s) => s.href);

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6 lg:px-8">
      <p className="text-sm text-muted-foreground">تماس با ما</p>
      <h1 className="mt-2 text-3xl font-bold sm:text-4xl">در ارتباط باشید</h1>
      <p className="mt-4 max-w-lg text-pretty leading-7 text-muted-foreground">
        برای سؤال درباره‌ی سفارش، سایز، یا هر موضوع دیگری، از راه‌های زیر با ما
        در تماس باشید.
      </p>

      <div className="mt-10 flex flex-col divide-y divide-border border-y border-border">
        {ROWS.map(({ icon: Icon, label, value, href, external }) => (
          <div key={label} className="flex items-center gap-4 py-5">
            <Icon className="size-5 shrink-0 text-accent" strokeWidth={1.6} />
            <div>
              <p className="text-xs text-muted-foreground">{label}</p>
              {href ? (
                <a
                  href={href}
                  dir={external ? undefined : "ltr"}
                  target={external ? "_blank" : undefined}
                  rel={external ? "noopener noreferrer" : undefined}
                  className="text-sm text-foreground hover:underline"
                >
                  {value}
                </a>
              ) : (
                <p className="text-sm text-foreground">{value}</p>
              )}
            </div>
          </div>
        ))}
        <div className="flex items-center gap-4 py-5">
            <CircleUserRound
              className="size-5 shrink-0 text-black"
              strokeWidth={1.6}
            />
            <div>
              <p className="text-xs text-muted-foreground">
                با ما در ارتباط باشید در
              </p>
              <div className="flex gap-2.5">
                {socialLinks.map(({ href, label, Icon }) => (
                  <a
                    href={href}
                    dir="ltr"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-foreground hover:underline p-2"
                  >
                    <Icon className="size-6" />
                  </a>
                ))}
              </div>
            </div>
          </div>
      </div>
    </div>
  );
}
