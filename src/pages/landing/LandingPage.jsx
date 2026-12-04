import { useEffect, useMemo, useRef, useState } from 'react';
import MachineCanvas from './MachineCanvas.jsx';
import { makeHeroSet, makePrintFarm, makeLaser, makeCnc, makeWaterjet } from './scene/machines.js';
import { SERVICES, LABS, TOOLS, COUNTS, allMachines } from './data.js';
import Diagram from './Diagram.jsx';
import './landing.css';

const BASE = import.meta.env.BASE_URL;
const STORY = SERVICES.filter((s) => s.model);
const MORE = SERVICES.filter((s) => !s.model);

/** Scroll to a section without touching the hash (the hash is the app router). */
function jump(e, id) {
  e.preventDefault();
  const el = document.getElementById(id);
  if (!el) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
}

function units(n) { return n == null ? 'Ask' : `×${n}`; }
function sumUnits(s) { return s.sites.reduce((n, x) => n + (x.units || 0), 0); }

export default function LandingPage() {
  useEffect(() => {
    const prev = document.title;
    document.title = 'Campus machines · MIT Facilities';
    document.documentElement.classList.add('landing-root');
    return () => { document.title = prev; document.documentElement.classList.remove('landing-root'); };
  }, []);

  return (
    <div className="lp">
      {/* Deal: kind tech (campus hardware directory). Palette: warm paper, charcoal, Manipal orange. Type: Archivo display + IBM Plex Mono figures. Hero: live 3D printer render. Effect: one WebGL scene (story); moment: scroll-turned machines. Radius soft. */}
      <LandingNav />
      <main>
        <Hero />
        <Story />
        <More />
        <Directory />
        <Labs />
        <Files />
        <Closing />
      </main>
      <LandingFooter />
    </div>
  );
}

function LandingNav() {
  const [open, setOpen] = useState(false);
  const links = [
    ['services', 'Services'],
    ['directory', 'All machines'],
    ['labs', 'Labs'],
    ['files', 'File prep'],
  ];
  return (
    <header className="lp-nav">
      <div className="wrap lp-nav-in">
        <a className="lp-brand" href="#/" onClick={(e) => jump(e, 'top')}>
          <img src={`${BASE}icon.svg`} alt="" width="28" height="28" />
          <span>MIT Facilities</span>
        </a>
        <nav className={`lp-links ${open ? 'is-open' : ''}`} aria-label="Sections">
          {links.map(([id, label]) => (
            <a key={id} href={`#/`} onClick={(e) => { setOpen(false); jump(e, id); }}>{label}</a>
          ))}
          <a className="btn btn-dark lp-nav-cta" href="#/machine-shop">Machine shop portal</a>
        </nav>
        <button className="lp-burger" aria-expanded={open} aria-label="Menu" onClick={() => setOpen((o) => !o)}>
          <span /><span />
        </button>
      </div>
    </header>
  );
}

function Hero() {
  const build = () => {
    const p = makeHeroSet();
    return { models: [p], views: [{ cam: [2.3, 1.55, 2.75], look: [0.1, 0.52, 0], fov: 28, turn: -0.35 }] };
  };
  const printers = sumUnits(SERVICES[0]);
  return (
    <section className="hero" id="top">
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="eyebrow">Manipal Institute of Technology · campus fabrication</p>
          <h1>Every machine on campus, sorted by the job you need done.</h1>
          <p className="hero-lede">
            {COUNTS.known} machines across {COUNTS.labs} labs, from {printers} 3D printers and a metal printer to
            CNC, laser, water jet and welding. Pick a service, see where it is and how to get time on it.
          </p>
          <div className="hero-actions">
            <a className="btn btn-primary" href="#/" onClick={(e) => jump(e, '3d-printing')}>Find a 3D printer</a>
            <a className="btn btn-ghost" href="#/student">Book a workshop machine</a>
          </div>
        </div>
        <div className="hero-visual">
          <MachineCanvas build={build} drag still={`${BASE}landing/stills/hero.webp`} label="A 3D printer printing a twisted vase, with finished parts beside it" />
        </div>
      </div>
      <div className="wrap">
        <ul className="rail" aria-label="Services">
          {SERVICES.map((s, i) => (
            <li key={s.id}>
              <a href="#/" onClick={(e) => jump(e, s.model ? s.id : 'more')}>
                <span className="rail-n">{String(i + 1).padStart(2, '0')}</span>
                <span className="rail-name">{s.name}</span>
                <span className="rail-count">{s.sites.length} {s.sites.length === 1 ? 'entry' : 'entries'}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Story() {
  const canvas = useRef(null);
  const refs = useRef([]);
  const [active, setActive] = useState(0);

  const build = () => ({
    models: [makePrintFarm(), makeLaser(), makeCnc(), makeWaterjet()],
    views: [
      { cam: [2.7, 2.2, 3.3], look: [0, 0.42, 0], fov: 30, turn: -0.35 },
      { cam: [1.9, 1.75, 2.35], look: [-0.05, 0.42, 0], fov: 30, turn: -0.3 },
      { cam: [1.95, 1.55, 2.4], look: [0, 0.7, 0], fov: 30, turn: -0.45 },
      { cam: [2.05, 1.8, 2.5], look: [0, 0.38, 0], fov: 30, turn: -0.3 },
    ],
  });

  useEffect(() => {
    const els = refs.current;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          const i = Number(e.target.dataset.i);
          setActive(i);
          canvas.current?.show(i);
        }
      }
    }, { rootMargin: '-45% 0px -45% 0px' });
    els.forEach((el) => el && io.observe(el));

    // Turn the machine on show as its section passes
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const vh = window.innerHeight;
        for (const el of els) {
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.top < vh * 0.5 && r.bottom > vh * 0.5) {
            const p = (vh * 0.5 - r.top) / r.height;
            canvas.current?.setTurn((p - 0.5) * 1.1);
          }
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { io.disconnect(); window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, []);

  return (
    <div className="story" id="services">
      <div className="story-stage" aria-hidden="false">
        <MachineCanvas ref={canvas} build={build} drag still={`${BASE}landing/stills/story.webp`} label="The machine for the service on screen" />
        <ol className="story-dots" aria-hidden="true">
          {STORY.map((s, i) => <li key={s.id} className={i === active ? 'on' : ''} />)}
        </ol>
      </div>
      <div className="story-steps">
        {STORY.map((s, i) => (
          <section key={s.id} id={s.id} data-i={i} ref={(el) => { refs.current[i] = el; }} className="story-step">
            <div className="story-card">
              <p className="story-index"><span>{String(i + 1).padStart(2, '0')}</span> / {String(STORY.length).padStart(2, '0')} · Service</p>
              <h2>{s.name}</h2>
              <p className="story-line">{s.line}</p>
              <ul className="sites">
                {s.sites.map((x, k) => {
                  const lab = LABS[x.lab];
                  return (
                    <li key={k} className="site">
                      <span className="site-units">{units(x.units)}</span>
                      <span className="site-body">
                        <strong>{x.what}</strong>
                        <span>{lab.name} · {lab.place}</span>
                      </span>
                      {x.note && <span className="site-note">{x.note}</span>}
                    </li>
                  );
                })}
              </ul>
              <p className="story-files"><span>Bring</span> {s.files}</p>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function More() {
  return (
    <section className="more" id="more">
      <div className="wrap">
        <h2>Four more services at the MIT Workshop</h2>
        <p className="section-lede">Conventional machining, welding, moulding and circuit boards, run by trained operators and makers.</p>
        <div className="more-grid">
          {MORE.map((s) => (
            <article key={s.id} className="card more-card">
              <Diagram kind={s.diagram} />
              <h3>{s.name}</h3>
              <p>{s.line}</p>
              <ul className="more-list">
                {s.sites.map((x, k) => <li key={k}>{x.what}<span>{LABS[x.lab].name}</span></li>)}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Directory() {
  const rows = useMemo(allMachines, []);
  const [filter, setFilter] = useState('all');
  const shown = filter === 'all' ? rows : rows.filter((r) => r.service === filter);
  return (
    <section className="directory" id="directory">
      <div className="wrap">
        <div className="dir-head">
          <h2>All campus machines by service</h2>
          <div className="chips" role="tablist" aria-label="Filter by service">
            <button role="tab" aria-selected={filter === 'all'} onClick={() => setFilter('all')}>All services</button>
            {SERVICES.map((s) => (
              <button key={s.id} role="tab" aria-selected={filter === s.id} onClick={() => setFilter(s.id)}>
                {s.name} <span>{s.sites.length}</span>
              </button>
            ))}
          </div>
        </div>
        <ul className="dir-list">
          {shown.map((r, i) => (
            <li key={`${r.service}-${i}`}>
              <a className="dir-row" href={r.labInfo.href} {...(r.labInfo.internal ? {} : { target: '_blank', rel: 'noreferrer' })}>
                <span className="dir-units">{units(r.units)}</span>
                <span className="dir-name">{r.what}<small>{r.serviceName}</small></span>
                <span className="dir-lab">{r.labInfo.name}<small>{r.labInfo.place}</small></span>
                <span className="dir-go">{r.labInfo.internal ? 'Book' : 'Lab info'}<Arrow /></span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Labs() {
  const byLab = Object.values(LABS).map((lab) => {
    const services = SERVICES.filter((s) => s.sites.some((x) => x.lab === lab.id));
    const count = SERVICES.flatMap((s) => s.sites).filter((x) => x.lab === lab.id).reduce((n, x) => n + (x.units || 0), 0);
    return { ...lab, services, count };
  });
  return (
    <section className="labs" id="labs">
      <div className="wrap">
        <h2>Four labs, one campus</h2>
        <p className="section-lede">Each lab runs its own machines and its own way in. The workshop takes bookings on this site.</p>
        <div className="labs-grid">
          {byLab.map((lab) => (
            <a key={lab.id} className="lab-card" href={lab.href} {...(lab.internal ? {} : { target: '_blank', rel: 'noreferrer' })}>
              <span className="lab-count">{lab.count ? lab.count : '—'}<small>{lab.count ? 'machines listed' : 'counts not published'}</small></span>
              <h3>{lab.name}</h3>
              <p className="lab-place">{lab.place}</p>
              <ul className="lab-tags">{lab.services.map((s) => <li key={s.id}>{s.name}</li>)}</ul>
              <p className="lab-access">{lab.access}</p>
              <span className="lab-cta">{lab.cta}<Arrow /></span>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

function Files() {
  return (
    <section className="files" id="files">
      <div className="wrap files-grid">
        <div>
          <h2>Bring a file the machine can read</h2>
          <p className="section-lede">Most delays come from the wrong file. Export the right format before you book.</p>
          <dl className="formats">
            {STORY.map((s) => (
              <div key={s.id}><dt>{s.name}</dt><dd>{s.files}</dd></div>
            ))}
            <div><dt>Circuit boards</dt><dd>Gerber and drill files</dd></div>
          </dl>
        </div>
        <ul className="tools">
          {TOOLS.map((t) => (
            <li key={t.name} className="card tool">
              <img src={`${BASE}landing/icons/${t.file}`} alt="" width="36" height="36" />
              <div>
                <h3>{t.name}</h3>
                <p>{t.use}</p>
                <span className="tool-for">{t.for}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="closing">
      <div className="wrap closing-in">
        <h2>Need a part from the MIT Workshop?</h2>
        <p>Send the drawing, the in-charge schedules it, an operator makes it. You follow every step online.</p>
        <div className="hero-actions">
          <a className="btn btn-primary" href="#/student">Start a request</a>
          <a className="btn btn-ghost-light" href="#/machine-shop">See machine status</a>
        </div>
      </div>
    </section>
  );
}

function LandingFooter() {
  return (
    <footer className="lp-foot">
      <div className="wrap lp-foot-in">
        <span>MIT Facilities · student project, not an official MAHE service</span>
        <span>Machine lists from manipal.edu, researcher.manipal.edu and fablabs.io · software marks via Simple Icons (CC0)</span>
      </div>
    </footer>
  );
}

function Arrow() {
  return (
    <svg className="arrow" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
