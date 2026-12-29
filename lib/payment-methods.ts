/**
 * The payment choices shown on the checkout's review step.
 *
 * Today there is one: Zibal. `logo` is a file in the project's `public/`
 * folder — to change the picture, replace `public/zibal.png` (or point
 * `logo` at another file there; PNG, JPG, SVG and WebP all work). If the
 * file is missing the checkout shows a card icon instead of a broken image.
 */
export type PaymentMethodOption = {
  id: string;
  title: string;
  description: string;
  /** Path inside `public/`, starting with a slash. */
  logo: string;
};

export const PAYMENT_METHODS: readonly PaymentMethodOption[] = [
  {
    id: "ZIBAL",
    title: "پرداخت آنلاین با زیبال",
    description:
      "پرداخت امن با کارت‌های بانکی عضو شتاب از طریق درگاه زیبال؛ پس از پرداخت به فروشگاه بازمی‌گردید.",
    logo: "/zibal.png",
  },
];
