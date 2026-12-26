/** @jsxImportSource react */
import {
  Body,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Tailwind,
  type TailwindConfig,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";

const tailwindConfig: TailwindConfig = {
  theme: {
    fontSize: {
      xs: ["12px", { lineHeight: "16px" }],
      sm: ["14px", { lineHeight: "20px" }],
      base: ["16px", { lineHeight: "24px" }],
      lg: ["18px", { lineHeight: "28px" }],
      xl: ["20px", { lineHeight: "28px" }],
      "2xl": ["24px", { lineHeight: "32px" }],
      "3xl": ["30px", { lineHeight: "36px" }],
      "4xl": ["36px", { lineHeight: "36px" }],
      "5xl": ["48px", { lineHeight: "1" }],
      "6xl": ["60px", { lineHeight: "1" }],
      "7xl": ["72px", { lineHeight: "1" }],
      "8xl": ["96px", { lineHeight: "1" }],
      "9xl": ["144px", { lineHeight: "1" }],
    },
    spacing: {
      px: "1px",
      0: "0",
      0.5: "2px",
      1: "4px",
      1.5: "6px",
      2: "8px",
      2.5: "10px",
      3: "12px",
      3.5: "14px",
      4: "16px",
      5: "20px",
      6: "24px",
      7: "28px",
      8: "32px",
      9: "36px",
      10: "40px",
      11: "44px",
      12: "48px",
      14: "56px",
      16: "64px",
      20: "80px",
      24: "96px",
      28: "112px",
      32: "128px",
      36: "144px",
      40: "160px",
      44: "176px",
      48: "192px",
      52: "208px",
      56: "224px",
      60: "240px",
      64: "256px",
      72: "288px",
      80: "320px",
      96: "384px",
    },
  },
};

export interface ErrorDigestProps {
  errors: { code: string; title: string; returned: boolean }[];
  /** How many didn't fit in `errors`. */
  more: number;
  url: string;
}

export function ErrorDigest(props: ErrorDigestProps): ReactNode {
  return (
    <Html>
      <Head />
      <Preview>{props.errors.map((error) => error.code).join(", ")}</Preview>
      <Tailwind config={tailwindConfig}>
        <Body className="mx-auto my-auto bg-[#203141] px-2 py-10 font-sans text-slate-800">
          <Container className="mx-auto max-w-[465px] py-5 text-center">
            <Heading className="m-0 font-semibold text-[30px] text-white">Tune Perfect</Heading>
          </Container>
          <Container className="mx-auto w-full max-w-[465px] rounded-lg bg-white p-[32px]">
            <Heading className="m-0 font-semibold text-[20px]">Errors</Heading>
            {props.errors.map((error) => (
              <Text key={`${error.code} ${error.title}`} className="m-0 pt-4">
                <strong>{error.title}</strong>
                <br />
                <span className="text-slate-500">
                  {error.code}, {error.returned ? "came back" : "new"}
                </span>
              </Text>
            ))}
            {props.more > 0 && <Text className="m-0 pt-4 text-slate-500">And {props.more} more</Text>}

            <Text className="m-0 pt-8 text-center">
              <a
                href={props.url}
                target="_blank"
                className="box-border inline-block w-full rounded-lg px-4 py-2 font-semibold text-[14px] text-white no-underline shadow-md"
                rel="noreferrer"
                style={{
                  background: "linear-gradient(to right, #36d1dc, #5b86e5)",
                }}
              >
                Show errors
              </a>
            </Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}

ErrorDigest.PreviewProps = {
  errors: [
    { code: "round.start", title: "Cannot read properties of undefined (reading 'players')", returned: true },
    { code: "youtube.play", title: "YouTubeError", returned: false },
  ],
  more: 2,
  url: "https://app.tuneperfect.localhost/admin/errors",
} satisfies ErrorDigestProps;

export default ErrorDigest;
