import { PersonaPicker } from "@/components/persona-picker";

const principles = [
  {
    title: "Facts come from tools",
    body: "Pickup dates, truck status, fees and invoices are read from simulated dispatch, CRM and billing data. The assistant never guesses them.",
  },
  {
    title: "Code decides, the model explains",
    body: "Report windows, holiday shifts and eligibility are deterministic rules with tests. The model cannot override them.",
  },
  {
    title: "Nothing happens without your click",
    body: "Tickets and bookings are prepared first and only created after you press Confirm.",
  },
  {
    title: "A person is always one click away",
    body: "Disputes, refunds, cancellations, safety issues and missing data go to staff with a summary and the evidence.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-12 px-4 py-12 sm:py-16">
      <header className="flex flex-col gap-4">
        <p className="text-sm font-medium text-primary">Greenfield Disposal · demo</p>
        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
          AI customer service that resolves routine issues and hands off the rest.
        </h1>
        <p className="text-lg text-muted-foreground">
          WasteCX AI is an independent portfolio prototype for a fictional waste hauler. Every
          customer, route and complaint here is synthetic.
        </p>
      </header>

      <PersonaPicker />

      <section aria-labelledby="principles" className="flex flex-col gap-4">
        <h2 id="principles" className="text-xl font-semibold">
          How it stays safe
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {principles.map((p) => (
            <li key={p.title} className="rounded-lg border bg-card p-4 text-card-foreground">
              <h3 className="font-medium">{p.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{p.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
