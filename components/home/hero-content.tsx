"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion, AnimatePresence } from "motion/react";
import Link from "next/link";
import Image from "next/image";

import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { HatchField } from "@/components/shared/hatch-field";
import { RulerStrip } from "@/components/shared/ruler-strip";
import { siteConfig } from "@/lib/content";

export function HeroContent({ heroImages }: { heroImages: string[] }) {
  const { hero } = siteConfig.home;
  const reduceMotion = useReducedMotion();
  const [currentSlide, setCurrentSlide] = useState(0);

  useEffect(() => {
    // Nothing to rotate with fewer than two images (and `% 0` is NaN).
    if (heroImages.length < 2) return;
    const interval = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % heroImages.length);
    }, 5000);

    return () => clearInterval(interval);
  }, [heroImages.length]);

  const currentImage = heroImages[currentSlide] ?? heroImages[0];

  return (
    <section className="relative m-4 min-h-[77vh] overflow-hidden rounded-[28px] border border-border md:min-h-[74vh]">
      {/* Background Image Slider */}
      <div className="absolute inset-0">
        {/* initial={false}: the first image is part of the server HTML and
            must be visible straight away — fading it in from opacity 0 only
            after hydration delays the page's largest paint (LCP). */}
        <AnimatePresence mode="sync" initial={false}>
          {currentImage && (
          <motion.div
            key={currentImage}
            initial={{
              opacity: 0,
              scale: 1.06,
            }}
            animate={{
              opacity: 1,
              scale: 1,
            }}
            exit={{
              opacity: 0,
            }}
            transition={{
              opacity: {
                duration: 0.8,
                ease: "easeInOut",
              },
              scale: {
                duration: 7,
                ease: "linear",
              },
            }}
            className="absolute inset-0"
          >
            {/* Was a CSS background-image — meant no alt text was even
                possible, and missed next/image's automatic
                optimization/priority-loading, on what's typically the
                single largest above-the-fold element (i.e. the one
                most likely to be the page's LCP element). */}
            <Image
              src={currentImage}
              alt={`${siteConfig.site.name} — ${hero.headline}`}
              fill
              priority={currentSlide === 0}
              sizes="100vw"
              className="object-cover object-center"
            />
          </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Subtle overall contrast */}
      <div className="absolute inset-0 z-[1] bg-black/20" />

      {/* Content readability gradient */}
      <div
        className="pointer-events-none absolute inset-0 z-[2]"
        style={{
          background:
            "linear-gradient(90deg, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.38) 38%, rgba(0,0,0,0.08) 72%, rgba(0,0,0,0.02) 100%)",
        }}
      />

      {/* Bottom vignette */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-40"
        style={{
          background: "linear-gradient(to top, rgba(0,0,0,0.35), transparent)",
        }}
      />

      {/* Content */}
      <div className="relative z-10 mx-auto flex min-h-[72vh] max-w-7xl items-end px-6 py-12 sm:min-h-[76vh] sm:px-8 sm:py-14 lg:px-12 lg:py-16">
        <motion.div
          initial={{
            opacity: 0,
            y: reduceMotion ? 0 : 20,
          }}
          animate={{
            opacity: 1,
            y: 0,
          }}
          transition={{
            duration: 0.8,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="max-w-2xl"
        >
          {/* Eyebrow */}
          <Badge
            variant="outline"
            className="mb-7 border-white py-1 text-white"
          >
            {hero.eyebrow}
          </Badge>

          {/* Heading */}
          <h1 className="max-w-[760px] text-4xl font-black leading-[0.95] tracking-[-0.04em] text-white sm:text-6xl md:text-7xl lg:text-[5.5rem]">
            {hero.headline}
          </h1>

          {/* Description */}
          <p className="mt-6 max-w-lg text-sm leading-7 text-white/75 sm:text-base sm:leading-8">
            {hero.subheadline}
          </p>

          {/* Actions */}
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button
              size="m"
              className="h-12 w-full rounded-full border border-white/30 bg-white/5 px-7 text-white backdrop-blur-sm hover:bg-white/10 hover:text-white sm:w-auto"
              asChild
            >
              <Link href={hero.ctaPrimary.href}>
                {hero.ctaPrimary.label}
                <ArrowLeft className="size-4" />
              </Link>
            </Button>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
