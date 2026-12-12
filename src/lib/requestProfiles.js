/**
 * What the request form asks for, per machine. The database columns stay the
 * same for every machine (title, purpose, material, quantity, est_hours,
 * file); only the labels, hints and accepted files change. "material" is the
 * free-text "detail" slot: material for workshop machines, programming
 * software for robots, components for trainers. Pages that show a request
 * use the same profile so the labels match what the student was asked.
 *
 * Picked by machine code prefix first, then by lab (category), else the
 * workshop default.
 */

const SAFETY_ROBOTICS = 'I have completed the Robotics Lab safety induction and will follow the lab rules for working near the robot.';

const WORKSHOP = {
  key: 'workshop',
  titlePlaceholder: 'e.g. Shaft for final-year project gearbox',
  purposeLabel: 'What you need made',
  purposeHint: 'Describe the part, sizes and tolerances. Mention if you will bring a drawing.',
  detail: { label: 'Material', placeholder: 'e.g. Mild steel bar, 40 mm' },
  quantity: { label: 'Quantity', max: 999 },
  hoursLabel: 'Estimated machine hours',
  file: {
    label: 'Drawing or CAD file',
    what: 'drawing, CAD or STL file',
    accept: '.pdf,.dxf,.dwg,.step,.stp,.iges,.igs,.stl,.f3d,.sldprt,.slddrw,.png,.jpg,.jpeg,.zip',
  },
  safety: null,
};

const ROBOT_ARM = {
  key: 'robot-arm',
  titlePlaceholder: 'e.g. Pick-and-place cell for final-year project',
  purposeLabel: 'Task and program description',
  purposeHint: 'What the robot will do, the gripper or tool, payload and work area, and whether you have tested the program in simulation first.',
  detail: { label: 'Programming software', placeholder: 'e.g. RobotStudio, RAPID' },
  quantity: { label: 'Students in the session', max: 10 },
  hoursLabel: 'Session length (hours)',
  file: {
    label: 'Robot program or code',
    what: 'robot program, code or project zip',
    accept: '.mod,.modx,.prg,.pgf,.sys,.rspag,.zip,.txt,.py,.pdf',
  },
  safety: SAFETY_ROBOTICS,
};

const UR_ARM = {
  ...ROBOT_ARM,
  key: 'robot-cobot',
  detail: { label: 'Programming software', placeholder: 'e.g. PolyScope, URScript, ROS 2 driver' },
  file: { ...ROBOT_ARM.file, accept: '.urp,.script,.installation,.zip,.txt,.py,.pdf' },
};

const MOBILE_ROBOT = {
  key: 'robot-mobile',
  titlePlaceholder: 'e.g. Autonomous navigation in the lab corridor',
  purposeLabel: 'Task and code description',
  purposeHint: 'What the robot should do (mapping, navigation, obstacle avoidance), the area or route, and the nodes or packages you will run.',
  detail: { label: 'ROS version and packages', placeholder: 'e.g. ROS 2 Humble, Nav2, slam_toolbox' },
  quantity: { label: 'Students in the session', max: 10 },
  hoursLabel: 'Session length (hours)',
  file: {
    label: 'ROS package or code',
    what: 'ROS package, launch files or code (zip a whole package)',
    accept: '.zip,.tar,.gz,.tgz,.py,.cpp,.h,.hpp,.launch,.xml,.yaml,.yml,.urdf,.xacro,.txt',
  },
  safety: SAFETY_ROBOTICS,
};

const TRAINER = {
  key: 'trainer',
  titlePlaceholder: 'e.g. Conveyor sorting with inductive and optical sensors',
  purposeLabel: 'Experiment and purpose',
  purposeHint: 'Which experiment you will run, what you want to measure or control, and the course or project it is for.',
  detail: { label: 'Modules or components needed', placeholder: 'e.g. inductive and ultrasonic sensors, signal conditioning module' },
  quantity: { label: 'Students in the group', max: 30 },
  hoursLabel: 'Session length (hours)',
  file: {
    label: 'Circuit diagram or program',
    what: 'circuit diagram, PLC program or notes',
    accept: '.pdf,.png,.jpg,.jpeg,.zip,.txt,.st,.xml,.project,.zap15,.zap16,.zap17,.zap18,.zap19',
  },
  safety: null,
};

const PLC_TRAINER = {
  ...TRAINER,
  key: 'trainer-plc',
  titlePlaceholder: 'e.g. Traffic light sequence in ladder logic',
  detail: { label: 'PLC software', placeholder: 'e.g. TIA Portal, CODESYS, ladder logic' },
  file: { ...TRAINER.file, label: 'PLC program or wiring diagram', what: 'PLC program (TIA Portal or CODESYS archive), wiring diagram or notes' },
};

const FLUID_POWER = {
  ...TRAINER,
  key: 'trainer-fluid',
  titlePlaceholder: 'e.g. Double-acting cylinder with meter-out speed control',
  detail: { label: 'Components needed', placeholder: 'e.g. double-acting cylinder, 5/2 solenoid valve, pressure gauge' },
  file: {
    label: 'Circuit diagram',
    what: 'hydraulic or pneumatic circuit (FluidSIM file, PDF or a photo of a hand drawing)',
    accept: '.ct,.pdf,.png,.jpg,.jpeg,.zip,.st,.xml,.txt',
  },
};

const IIOT = {
  ...TRAINER,
  key: 'trainer-iiot',
  titlePlaceholder: 'e.g. Wireless temperature logging with CC3100',
  detail: { label: 'Boards, modules and toolchain', placeholder: 'e.g. TIVA C, Code Composer Studio' },
  file: {
    label: 'Code or firmware',
    what: 'code, firmware or Packet Tracer file (zip a whole project)',
    accept: '.zip,.c,.h,.cpp,.ino,.py,.bin,.hex,.pkt,.txt,.pdf',
  },
};

const BY_CODE = [
  ['ROB-ABB', ROBOT_ARM],
  ['ROB-UR', UR_ARM],
  ['ROB-TB', MOBILE_ROBOT],
  ['IEL-PLC', PLC_TRAINER],
  ['HPL-EPN', { ...FLUID_POWER, detail: { label: 'Components and PLC software', placeholder: 'e.g. 5/2 solenoid valves, proximity sensors, ladder logic' } }],
];

const BY_CATEGORY = {
  'Robotics Lab': ROBOT_ARM,
  'Sensorics and PLC Lab': TRAINER,
  'Hydraulics and Pneumatics Lab': FLUID_POWER,
  'IIoT Lab': IIOT,
};

/** machine: { code, category } (any machine row or a request's machine join). */
export function requestProfile(machine) {
  const code = (machine?.code || '').toUpperCase();
  const hit = BY_CODE.find(([prefix]) => code.startsWith(prefix));
  if (hit) return hit[1];
  return BY_CATEGORY[machine?.category] || WORKSHOP;
}

/** Line added to the purpose text when the student ticks the safety box. */
export const SAFETY_LINE = 'Safety induction: completed (confirmed by the student).';
