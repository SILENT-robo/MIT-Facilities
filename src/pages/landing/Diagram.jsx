/*
  Small line schematics for the service cards. Each loops in about 3 s
  (CSS in landing.css) and restarts when the card is hovered.
*/
export default function Diagram({ kind }) {
  return (
    <div className={`dg dg-${kind}`} aria-hidden="true">
      <svg viewBox="0 0 240 120" width="100%" height="100%">
        {kind === 'lathe' && <Lathe />}
        {kind === 'weld' && <Weld />}
        {kind === 'mould' && <Mould />}
        {kind === 'pcb' && <Pcb />}
      </svg>
    </div>
  );
}

function Lathe() {
  return (
    <g>
      <rect x="18" y="34" width="34" height="52" rx="4" className="dg-solid" />
      <rect x="52" y="46" width="150" height="28" rx="2" className="dg-stock" />
      <g className="dg-spin">
        {Array.from({ length: 12 }).map((_, i) => <line key={i} x1={60 + i * 12} y1="46" x2={54 + i * 12} y2="74" className="dg-thin" />)}
      </g>
      <rect x="202" y="52" width="20" height="16" rx="2" className="dg-solid" />
      <g className="dg-tool"><path d="M120 92 l10 -16 l10 16 z" className="dg-accent" /><rect x="122" y="92" width="16" height="14" className="dg-solid" /></g>
      <line x1="18" y1="108" x2="222" y2="108" className="dg-line" />
    </g>
  );
}

function Weld() {
  return (
    <g>
      <rect x="20" y="70" width="98" height="20" rx="2" className="dg-solid" />
      <rect x="122" y="70" width="98" height="20" rx="2" className="dg-solid" />
      <line x1="30" y1="70" x2="210" y2="70" className="dg-bead" />
      <g className="dg-torch">
        <path d="M0 -50 L0 -8" className="dg-line" />
        <path d="M-7 -18 h14 l-4 10 h-6 z" className="dg-accent" />
        <circle cx="0" cy="-2" r="9" className="dg-glow" />
      </g>
    </g>
  );
}

function Mould() {
  return (
    <g>
      <path d="M28 22 h40 l-12 22 h-16 z" className="dg-solid" />
      <rect x="40" y="44" width="120" height="24" rx="4" className="dg-solid" />
      <rect x="44" y="50" width="112" height="12" rx="2" className="dg-fillbar" />
      <path d="M160 56 h14" className="dg-line" />
      <rect x="174" y="28" width="46" height="58" rx="4" className="dg-line-box" />
      <path d="M184 40 h26 v34 h-26 z" className="dg-cavity" />
      <line x1="20" y1="104" x2="220" y2="104" className="dg-line" />
    </g>
  );
}

function Pcb() {
  return (
    <g>
      <rect x="20" y="16" width="200" height="88" rx="6" className="dg-board" />
      <path d="M40 40 h50 v40 h60 v-30 h50" className="dg-trace" />
      <path d="M40 40 h50 v40 h60 v-30 h50" className="dg-pulse" />
      <path d="M40 90 h30 v-24 h30" className="dg-trace" />
      {[[40, 40], [200, 50], [40, 90], [100, 66], [150, 80]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="5" className="dg-pad" />)}
      <rect x="112" y="26" width="30" height="22" rx="2" className="dg-solid" />
    </g>
  );
}
