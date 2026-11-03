import type { Metadata } from "next";
import { Heading } from "@/app/components/ui/Heading";
import { HeadingVariant } from "@/lib/enums/ui/heading-variant";
import { TERMINOS_CONTENIDO, TERMINOS_TITULO_TEXT } from "@/lib/constants/textos/terminos";

export const metadata: Metadata = { title: TERMINOS_TITULO_TEXT };

export default function TerminosPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-4 bg-white px-4 py-8 text-slate-800">
      <Heading level={1} variant={HeadingVariant.PAGE}>
        {TERMINOS_TITULO_TEXT}
      </Heading>
      <div className="whitespace-pre-line text-sm leading-relaxed">{TERMINOS_CONTENIDO}</div>
    </main>
  );
}
