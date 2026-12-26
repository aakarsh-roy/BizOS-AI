import localFont from "next/font/local";

/*
  Both families are SIL OFL and come from npm, so a build never contacts a font
  service. The extended files hold the rupee sign and accented letters and load
  only when a page uses them.
*/
const text = localFont({
  src: "../node_modules/@fontsource-variable/public-sans/files/public-sans-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-text",
});

const textExtended = localFont({
  src: "../node_modules/@fontsource-variable/public-sans/files/public-sans-latin-ext-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-text-ext",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+100-24F, U+1E00-1EFF, U+20A0-20AB, U+20AD-20C0, U+2113" }],
});

const heading = localFont({
  src: "../node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2",
  weight: "400 900",
  variable: "--font-heading",
});

const headingExtended = localFont({
  src: "../node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-ext-wght-normal.woff2",
  weight: "400 900",
  variable: "--font-heading-ext",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+100-24F, U+1E00-1EFF, U+20A0-20AB, U+20AD-20C0, U+2113" }],
});

export const fontVariables = [text, textExtended, heading, headingExtended].map((font) => font.variable).join(" ");
