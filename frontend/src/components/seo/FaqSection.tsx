export interface Faq {
  question: string;
  answer: string;
}

export const faqJsonLd = (faq: Faq[]) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faq.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: q.answer } })),
});

export const jsonLdHtml = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, '\\u003c') });

/** Questions people type into Google, answered in full on the page so they can be quoted. */
export function FaqSection({ faq }: { faq: Faq[] }) {
  return (
    <section aria-labelledby="faq-h" className="flex max-w-[68ch] flex-col gap-3">
      <h2 id="faq-h" className="font-heading text-h2 text-text-primary">Questions</h2>
      {faq.map((q) => (
        <div key={q.question} className="rounded-2xl border border-border/80 bg-card p-4">
          <h3 className="font-heading text-body-emphasis text-text-primary">{q.question}</h3>
          <p className="mt-1 text-body text-text-secondary">{q.answer}</p>
        </div>
      ))}
    </section>
  );
}
