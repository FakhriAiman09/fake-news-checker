// Shows the free file-metadata check from backend/provenance.py (embedded AI labels, C2PA, camera EXIF).
const TONE = {
  ai_marker: "border-rose-500/25 bg-rose-500/5 text-rose-500",
  camera_metadata: "border-emerald-500/25 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400",
  none: "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400",
};

export default function ProvenanceNote({ provenance }) {
  if (!provenance || !provenance.checked) return null;
  const tone = TONE[provenance.verdict] || TONE.none;
  const exif = provenance.exif || {};
  const c2pa = provenance.c2pa || {};
  const camera = [exif.make, exif.model].filter(Boolean).join(" ");

  return (
    <div className={`rounded-xl border px-4 py-3 text-xs flex flex-col gap-1 ${tone}`}>
      <span className="text-[10px] font-semibold uppercase tracking-widest opacity-80">File metadata</span>
      <span className="leading-relaxed">{provenance.summary}</span>
      {(provenance.aiMarkers || []).length > 0 && (
        <ul className="list-disc pl-4">
          {provenance.aiMarkers.map((m) => <li key={m}>{m}</li>)}
        </ul>
      )}
      {(camera || exif.takenAt || exif.software) && (
        <span className="opacity-80">
          {camera && <>Camera: {camera}. </>}
          {exif.takenAt && <>Taken: {exif.takenAt}. </>}
          {exif.software && <>Software: {exif.software}.</>}
        </span>
      )}
      {c2pa.present && (
        <span className="opacity-80">
          Content Credentials (C2PA): {c2pa.verified === true ? "signature valid" : c2pa.verified === false ? "signature could not be validated" : "present, not verified"}
          {c2pa.issuer ? `, signed by ${c2pa.issuer}` : ""}.
        </span>
      )}
    </div>
  );
}
