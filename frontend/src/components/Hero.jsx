export default function Hero() {
  return (
    <div className="py-14 text-center">
      <div className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-violet-500/10 text-violet-400 border border-violet-500/20 mb-5 tracking-widest uppercase">
        AI Fact Checker
      </div>
      <h1 className="text-4xl sm:text-5xl font-extrabold text-slate-900 dark:text-white leading-tight tracking-tight mb-4">
        Fact-check anything<br />
        <span className="text-slate-400 dark:text-slate-500">in seconds.</span>
      </h1>
      <p className="text-slate-500 dark:text-slate-400 text-base sm:text-lg max-w-xl mx-auto leading-relaxed">
        Verify YouTube videos, TikToks, images, or plain text. We will
        extract every claim and gives you a verdict for each one.
      </p>
    </div>
  );
}
