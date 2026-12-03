// "How it works" page. Keep the numbers here in step with backend/trust.py and backend/pipeline.py.

const STEPS = [
  {
    title: "1. Pull out the claims",
    body: "Claude reads the transcript, article or image text and lists up to 5 specific, checkable claims. Opinions and predictions are skipped.",
  },
  {
    title: "2. Look up published fact-checks",
    body: "Each claim is searched in the Google Fact Check Tools database, which collects reviews from professional fact-checking organisations worldwide, in every language.",
  },
  {
    title: "3. Verify with news from several regions",
    body: "Claude weighs the claim against those fact-checks and, when fact-checkers have not settled it, searches the web in English and the local language. It is told to use outlets from at least two world regions and not to default to Western media.",
  },
  {
    title: "4. Calculate confidence",
    body: "Plain code (not AI) adjusts Claude's confidence using the evidence, so the same evidence always gives the same score. Every adjustment is shown under \"Why this score?\" on each claim.",
  },
];

const ADJUSTMENTS = [
  ["Published fact-checkers agree with the verdict", "+15"],
  ["Sources confirm it across 3 or more world regions", "+8"],
  ["Sources come from outlets we can't place by country", "−5"],
  ["Fact-checkers have ruled, but we said \"Can't verify\"", "−10"],
  ["All sources come from one region", "−10"],
  ["Media in different regions disagree", "−15"],
  ["Only state-affiliated media were found", "−20"],
  ["No verifiable sources at all", "−25"],
  ["Published fact-checkers disagree with the verdict", "−25"],
];

const LABELS = [
  ["Likely true", "The evidence found supports the claim."],
  ["Likely false", "The evidence found contradicts the claim."],
  ["Misleading", "Partly accurate, but missing context or exaggerated."],
  ["Can't verify", "Not enough reliable evidence either way. This is an honest answer, not a failure."],
];

const LIMITS = [
  "This is an AI-assisted estimate, not a human fact-check. Read the linked sources before relying on a result.",
  "Accuracy has not been formally published yet. The team measures it with a benchmark of claims with known answers (benchmark/ in the repository).",
  "News searches are capped to keep costs down, so some claims are checked without fresh web sources. Those claims get lower confidence.",
  "Very recent events may not have fact-checks or news coverage yet.",
  "AI-image and AI-video detection is an estimate. Claude's visual judgement alone is capped at 70% confidence. Higher confidence needs stronger evidence: a fact-checker's review of the same media, or the file's own metadata saying an AI tool made it.",
  "Missing metadata proves nothing. Screenshots, social media and messaging apps strip it, and metadata can be forged.",
];

const PRIVACY = [
  "Videos are never uploaded for the AI-media check. Your browser takes 6 still frames and only those are sent.",
  "Text, frames and images are sent to Anthropic's Claude API for analysis. Claim text is sent to Google Fact Check.",
  "Results (verdicts, scores, sources) are cached so the same video isn't paid for twice. Uploaded files and frames are not stored.",
  "\"Report a mistake\" saves the claim, the verdict and your optional comment. Nothing else about you is stored.",
];

function Section({ title, children }) {
  return (
    <section className="mb-10">
      <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-3">{title}</h2>
      {children}
    </section>
  );
}

function List({ items }) {
  return (
    <ul className="flex flex-col gap-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-5">
      {items.map((t) => <li key={t}>{t}</li>)}
    </ul>
  );
}

export default function Methodology() {
  return (
    <article className="py-10">
      <a href="#" className="text-xs text-violet-500 hover:text-violet-400">← Back to the checker</a>
      <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-4 mb-2">How Siasat checks a claim</h1>
      <p className="text-slate-500 dark:text-slate-400 mb-10 leading-relaxed">
        What happens between pasting content and seeing a verdict, how the score is calculated, and what the tool can&rsquo;t do.
      </p>

      <Section title="The pipeline">
        <div className="grid gap-3 sm:grid-cols-2">
          {STEPS.map((s) => (
            <div key={s.title} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 mb-1">{s.title}</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{s.body}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="How confidence is adjusted">
        <p className="text-sm text-slate-600 dark:text-slate-300 mb-3 leading-relaxed">
          Claude gives a starting confidence. These rules then move it up or down (final range 5–98%). The trust score
          for a claim is the chance it is true. A claim that fact-checkers rated false is never shown above 45.
        </p>
        <table className="w-full text-sm border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <thead className="bg-slate-100 dark:bg-slate-900 text-left text-xs text-slate-500">
            <tr><th className="px-3 py-2 font-semibold">Evidence</th><th className="px-3 py-2 font-semibold text-right">Change</th></tr>
          </thead>
          <tbody>
            {ADJUSTMENTS.map(([what, delta]) => (
              <tr key={what} className="border-t border-slate-200 dark:border-slate-800">
                <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{what}</td>
                <td className={`px-3 py-2 text-right font-semibold ${delta.startsWith("+") ? "text-emerald-500" : "text-rose-500"}`}>{delta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="What the labels mean">
        <dl className="grid gap-2 text-sm">
          {LABELS.map(([label, meaning]) => (
            <div key={label} className="flex gap-3">
              <dt className="w-28 flex-shrink-0 font-semibold text-slate-800 dark:text-slate-100">{label}</dt>
              <dd className="text-slate-600 dark:text-slate-300">{meaning}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section title="Limits"><List items={LIMITS} /></Section>
      <Section title="Your data"><List items={PRIVACY} /></Section>

      <Section title="Found a mistake?">
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Use &ldquo;Report a mistake&rdquo; on any claim. Reports are reviewed and added to the benchmark, so the same error
          can be measured and fixed.
        </p>
      </Section>
    </article>
  );
}
