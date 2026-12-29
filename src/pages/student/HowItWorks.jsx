const STEPS = [
  { title: 'You start a project and send a request', body: 'Name your faculty guide and teammates once, on the project. Then pick a machine or lab station and a day. The form asks for what that machine needs: a part and material for workshop machines, a task and program for robots, an experiment for trainers.' },
  { title: 'Your faculty guide approves', body: 'They review the request, approve it, or ask you for changes. Approving the first one also confirms your project.' },
  { title: 'The in-charge schedules it', body: 'They book machine time and assign an operator, or ask you for changes.' },
  { title: 'An operator runs the job', body: 'You can see when it is on the machine. Bring your material, code or program files if you are supplying them.' },
  { title: 'You collect your part or wrap up', body: 'Once it is marked completed, pick up your part from the machine shop. For lab sessions, completed means your session is done.' },
];

/** rooms: whether any open facility books out rooms, which need no operator. */
export default function HowItWorks({ rooms = false }) {
  return (
    <section className="st-how" aria-labelledby="st-how-h">
      <h2 id="st-how-h" className="st-how-title">How it works</h2>
      <ol className="st-steps">
        {STEPS.map((s) => (
          <li key={s.title}>
            <strong>{s.title}</strong>
            <span>{s.body}{rooms && s.title === 'An operator runs the job' ? ' Rooms are booked without an operator.' : ''}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
