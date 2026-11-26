async function getBackendStatus() {
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

  try {
    const response = await fetch(`${baseUrl}/health`, { cache: "no-store" });
    if (!response.ok) return "Backend unavailable";
    const data = (await response.json()) as { status?: string };
    return data.status === "ok" ? "Backend connected" : "Backend response received";
  } catch {
    return "Backend unavailable";
  }
}

export default async function Home() {
  const backendStatus = await getBackendStatus();

  return (
    <main className="min-h-screen p-6 md:p-10">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-col gap-4 border-b border-[var(--border)] pb-6 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs tracking-[0.28em] text-[var(--accent)]">SIMULATION PLATFORM</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">CHHAYA</h1>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Synthetic scenario visualization and analysis
            </p>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-emerald-400" />
            {backendStatus}
          </div>
        </header>

        <section className="mt-8 grid gap-4 lg:grid-cols-[1fr_320px]">
          <div className="min-h-[420px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-medium">Simulation View</h2>
              <span className="text-xs text-[var(--muted)]">Phase 1 foundation</span>
            </div>
            <div className="mt-5 flex min-h-[340px] items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[#0b1118] p-6 text-center">
              <div>
                <div className="mx-auto mb-4 h-16 w-16 rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/5" />
                <p className="text-sm text-[var(--muted)]">
                  Globe visualization will be implemented in Phase 3.
                </p>
              </div>
            </div>
          </div>

          <aside className="space-y-4">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="font-medium">Project Status</h2>
              <div className="mt-4 space-y-3 text-sm">
                <StatusRow label="Phase 0 · Blueprint" value="Complete" />
                <StatusRow label="Phase 1 · Foundation" value="In progress" />
                <StatusRow label="Phase 2 · Simulation" value="Pending" />
                <StatusRow label="Phase 3 · Globe" value="Pending" />
                <StatusRow label="Phase 5 · AI Advisor" value="Pending" />
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="font-medium">Scenario</h2>
              <p className="mt-2 text-sm text-[var(--muted)]">
                Synthetic demo scenarios will be added in Phase 2.
              </p>
              <button
                disabled
                className="mt-4 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--muted)] opacity-60"
              >
                Scenario selector · coming soon
              </button>
            </div>
          </aside>
        </section>

        <footer className="mt-8 border-t border-[var(--border)] pt-4 text-xs text-[var(--muted)]">
          CHHAYA prototype · Synthetic data only · Phase 1
        </footer>
      </div>
    </main>
  );
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[var(--muted)]">{label}</span>
      <span>{value}</span>
    </div>
  );
}
