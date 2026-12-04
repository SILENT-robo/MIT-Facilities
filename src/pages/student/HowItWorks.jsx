const STEPS = [
  { title: 'You submit a request', body: 'Pick a machine, a day and your faculty guide, and describe the part, material and quantity.' },
  { title: 'Your faculty guide approves', body: 'They review the request, approve it, or ask you for changes.' },
  { title: 'The in-charge schedules it', body: 'They book machine time and assign an operator, or ask you for changes.' },
  { title: 'An operator runs the job', body: 'You can see when it is on the machine. Bring your material if you are supplying it.' },
  { title: 'You collect your part', body: 'Once it is marked completed, pick it up from the machine shop.' },
];

export default function HowItWorks() {
  return (
    <section className="st-how" aria-labelledby="st-how-h">
      <h2 id="st-how-h" className="st-how-title">How it works</h2>
      <ol className="st-steps">
        {STEPS.map((s) => (
          <li key={s.title}>
            <strong>{s.title}</strong>
            <span>{s.body}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
