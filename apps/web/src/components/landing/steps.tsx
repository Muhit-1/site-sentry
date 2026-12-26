/** The order matters here, so the numbers are real: this is what happens, step by step. */
const STEPS = [
  { title: 'Three checks fail in a row', body: 'One miss is noise. Three in a row opens an incident.', range: 'entry 0% cover 25%' },
  { title: 'One alert goes out', body: 'By email, Telegram, webhook or phone. Once, not every minute.', range: 'entry 10% cover 30%' },
  { title: 'The AI suggests where to look', body: 'A short reading of the failure, always marked as a suggestion.', range: 'entry 20% cover 35%' },
  { title: 'Someone acknowledges', body: 'Your team sees who is on it, so nobody doubles up.', range: 'entry 30% cover 40%' },
  { title: 'Two good checks close it', body: 'You get a recovery message with the total downtime.', range: 'entry 40% cover 45%' },
];

export function Steps() {
  return (
    <section id="how" className="border-t border-line">
      <div className="mx-auto max-w-[1240px] px-6 pb-[104px] pt-24 sm:px-8">
        <h2 className="reveal m-0 mb-12 max-w-[720px] font-display text-[clamp(30px,3.4vw,46px)] font-semibold leading-[1.05] tracking-[-0.03em]">
          From the first failure to the all-clear
        </h2>
        <div aria-hidden="true" className="-mb-0.5 h-0.5 bg-line">
          <div className="fill-x h-0.5 bg-ink" />
        </div>
        <ol className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-8 p-0">
          {STEPS.map((step, i) => (
            <li key={step.title} className="reveal pt-5" style={{ animationRange: step.range }}>
              <span className="font-mono text-[11px] text-label">{i + 1}</span>
              <h3 className="mb-1.5 mt-2 text-lg font-semibold">{step.title}</h3>
              <p className="m-0 text-[15px] text-ink-soft">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
