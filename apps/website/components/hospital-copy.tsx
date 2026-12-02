'use client';
import { hospitalDisplayText, translate, useLanguage } from '@hms/ui';

/** Emphasis is React text, never injected HTML or a change to the source record. */
export function EmphasizedText({ text }: { text: string }) {
  return (
    <>
      {hospitalDisplayText(text)
        .split(
          /(Rajnish Memorial Hospital|Dr\. Ambedkar Ranjan|रजनीश मेमोरियल हॉस्पिटल|डॉ\.? अंबेडकर रंजन|Bihar Darshan News|Dainik Bhaskar|Akashvani Sasaram)/g,
        )
        .map((part, i) =>
          /^(Rajnish Memorial Hospital|Dr\. Ambedkar Ranjan|रजनीश मेमोरियल हॉस्पिटल|डॉ\.? अंबेडकर रंजन)$/.test(
            part,
          ) ? (
            <strong key={i}>{part}</strong>
          ) : /^(Bihar Darshan News|Dainik Bhaskar|Akashvani Sasaram)$/.test(part) ? (
            <em key={i}>{part}</em>
          ) : (
            part
          ),
        )}
    </>
  );
}
export function HospitalCopy({ en, hi }: { en: string; hi?: string }) {
  const lang = useLanguage();
  return <EmphasizedText text={lang === 'hi' ? hi || translate(en, lang) : en} />;
}
