// The Research tab: the NIFTY research dashboard (research/), shown whole inside the app.
// It keeps its own tabs, theme toggle and ⟳ Refresh button; its files come from /api/research/*.
export default function Page() {
  return (
    <iframe
      src="/api/research/page"
      title="Research"
      className="-m-6 block w-[calc(100%+3rem)] h-[calc(100%+3rem)] border-0"
    />
  );
}
