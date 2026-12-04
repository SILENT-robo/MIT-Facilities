/*
  Campus machines, grouped by the service they provide.

  Sources (checked December 2026):
  - MIT Workshop machines: manipal.edu MIT Workshop lab page, and the
    machine shop seed in supabase/migrations.
  - Advanced 3D Printing Lab: manipal.edu news, "Advanced 3D printing lab at
    Manipal Institute of Technology" (9 polymer printers, 1 LPBF metal printer,
    free academic printing, about Rs 800/h metal running cost).
  - IIoT Lab FDM printer: researcher.manipal.edu equipment record
    (Academic Block 1, first floor).
  - Makerspace, Innovation Centre: fablabs.io lab record (capabilities only,
    unit counts not published).

  `units: null` means the lab lists the capability but not how many machines.
  Edit this file when a lab confirms its list.
*/

export const LABS = {
  workshop: {
    id: 'workshop',
    name: 'MIT Workshop',
    place: 'Opposite the Chemical Engineering Department',
    access: 'Book online, an operator runs the job',
    href: '#/student',
    cta: 'Book a machine',
    internal: true,
  },
  am: {
    id: 'am',
    name: 'Advanced 3D Printing Lab',
    place: 'MIT campus, School of Mechanical Engineering',
    access: 'Academic printing is free',
    href: 'https://www.manipal.edu/news-and-events/news/advanced-3d-printing-lab-manipal-institute-technology-transforms',
    cta: 'Read about the lab',
  },
  iiot: {
    id: 'iiot',
    name: 'IIoT Lab',
    place: 'Academic Block 1, first floor',
    access: 'Internal and external users, ask the lab manager',
    href: 'https://researcher.manipal.edu/en/equipments/fuse-deposition-modelling-3d-printer/',
    cta: 'See the equipment record',
  },
  makerspace: {
    id: 'makerspace',
    name: 'Makerspace',
    place: 'Innovation Centre, MIT campus',
    access: 'Student makers and startup teams',
    href: 'https://fablabs.io/labs/makerspacemanipal',
    cta: 'See the lab record',
  },
};

export const SERVICES = [
  {
    id: '3d-printing',
    name: '3D printing',
    model: 'printers',
    line: 'Plastic prototypes, jigs and housings from an STL, and fully dense metal parts from the campus LPBF printer.',
    files: 'STL, 3MF, STEP',
    sites: [
      { lab: 'am', units: 9, what: 'Polymer 3D printers', note: 'Free for academic work' },
      { lab: 'am', units: 1, what: 'Metal printer, laser powder bed fusion', note: 'About ₹800 an hour to run' },
      { lab: 'workshop', units: 1, what: 'Polymer 3D printer', note: 'PLA, ABS, nylon, carbon-fibre nylon, PVA support' },
      { lab: 'iiot', units: 1, what: 'FDM 3D printer', note: 'Open to internal and external users' },
      { lab: 'makerspace', units: null, what: '3D printers', note: 'For student and startup builds' },
    ],
  },
  {
    id: 'laser-cutting',
    name: 'Laser cutting',
    model: 'laser',
    line: 'Cut and engrave acrylic, plywood and card from a vector drawing, accurate to a fraction of a millimetre.',
    files: 'DXF, SVG',
    sites: [
      { lab: 'workshop', units: 1, what: 'Laser cutting machine', note: 'Cutting and engraving sheet stock' },
      { lab: 'makerspace', units: null, what: 'Laser cutter', note: 'Sheet cutting and engraving' },
    ],
  },
  {
    id: 'cnc-machining',
    name: 'CNC machining',
    model: 'cnc',
    line: 'Shafts, brackets and housings cut from metal bar and block, to the tolerances on your drawing.',
    files: 'STEP and a dimensioned PDF drawing',
    sites: [
      { lab: 'workshop', units: 1, what: 'CNC vertical machining centre', note: 'Prismatic parts, pockets, contours' },
      { lab: 'workshop', units: 1, what: 'CNC turning centre', note: 'Shafts, bushes, threads' },
      { lab: 'workshop', units: 1, what: 'CNC turn-mill centre', note: 'Turned and milled in one setup' },
      { lab: 'makerspace', units: null, what: 'CNC and precision milling', note: 'Small parts and moulds' },
    ],
  },
  {
    id: 'jet-and-spark',
    name: 'Water jet and EDM',
    model: 'waterjet',
    line: 'Cold cuts through steel, glass and stone, and spark erosion for hardened parts no cutter can touch.',
    files: 'DXF for profiles, STEP for cavities',
    sites: [
      { lab: 'workshop', units: 1, what: 'Abrasive water jet', note: 'Metal, glass, stone, composites' },
      { lab: 'workshop', units: 1, what: 'Wire EDM', note: 'Profiles in hardened steel' },
      { lab: 'workshop', units: 1, what: 'Spark erosion (die sinking)', note: 'Cavities and fine features' },
      { lab: 'workshop', units: 1, what: 'EDM drilling', note: 'Small, deep holes' },
    ],
  },
  {
    id: 'manual-machining',
    name: 'Manual machining',
    diagram: 'lathe',
    line: 'Turning, milling, grinding, shaping and drilling on conventional machines.',
    sites: [
      { lab: 'workshop', units: 1, what: 'Centre lathe' },
      { lab: 'workshop', units: 1, what: 'Milling machine' },
      { lab: 'workshop', units: 1, what: 'Grinding machine' },
      { lab: 'workshop', units: 1, what: 'Shaping machine' },
      { lab: 'workshop', units: 1, what: 'Drilling machine' },
      { lab: 'workshop', units: 1, what: 'Diamond cutting machine' },
    ],
  },
  {
    id: 'welding',
    name: 'Welding',
    diagram: 'weld',
    line: 'Steel frames, stainless and aluminium joints, brazing and gas cutting.',
    sites: [
      { lab: 'workshop', units: 1, what: 'Electric arc welding' },
      { lab: 'workshop', units: 1, what: 'TIG and MIG welding' },
      { lab: 'workshop', units: 1, what: 'Oxy-acetylene welding' },
    ],
  },
  {
    id: 'moulding',
    name: 'Injection moulding',
    diagram: 'mould',
    line: 'Short runs of identical plastic parts once the design is settled.',
    sites: [
      { lab: 'workshop', units: 1, what: 'Plastic injection moulding' },
    ],
  },
  {
    id: 'electronics',
    name: 'Circuit boards',
    diagram: 'pcb',
    line: 'Milled prototype PCBs and vinyl-cut stencils and labels.',
    sites: [
      { lab: 'makerspace', units: null, what: 'Circuit production' },
      { lab: 'makerspace', units: null, what: 'Vinyl cutter' },
    ],
  },
];

export const TOOLS = [
  { file: 'freecad.svg', name: 'FreeCAD', use: 'Free parametric CAD. Export STEP for machining and STL for printing.', for: 'CNC, 3D printing' },
  { file: 'autodesk.svg', name: 'Autodesk Fusion', use: 'Free for students. CAD, drawings and CAM in one file.', for: 'CNC, 3D printing' },
  { file: 'blender.svg', name: 'Blender', use: 'Organic and sculpted shapes. Check the mesh is closed before export.', for: '3D printing' },
  { file: 'inkscape.svg', name: 'Inkscape', use: 'Vector drawings for the laser and water jet. Convert text to paths.', for: 'Laser, water jet' },
  { file: 'lightburn.svg', name: 'LightBurn', use: 'Set cut and engrave layers before you hand over the file.', for: 'Laser' },
  { file: 'kicad.svg', name: 'KiCad', use: 'Free schematic and board layout. Export Gerbers for the board mill.', for: 'Circuit boards' },
];

/** Every machine as one flat list, for the directory. */
export function allMachines() {
  const rows = [];
  for (const s of SERVICES) {
    for (const site of s.sites) rows.push({ ...site, service: s.id, serviceName: s.name, labInfo: LABS[site.lab] });
  }
  return rows;
}

export const COUNTS = (() => {
  const known = SERVICES.flatMap((s) => s.sites).reduce((n, x) => n + (x.units || 0), 0);
  return { known, labs: Object.keys(LABS).length, services: SERVICES.length };
})();
