/** Shown on every page (PRD release criteria: synthetic-data banner visible). */
export function DemoNotice() {
  return (
    <div
      role="note"
      aria-label="Demo notice"
      className="bg-notice px-4 py-2 text-center text-sm text-notice-foreground"
    >
      Demo with synthetic data. Greenfield Disposal is fictional and not affiliated with any real
      company. Do not enter personal information.
    </div>
  );
}
