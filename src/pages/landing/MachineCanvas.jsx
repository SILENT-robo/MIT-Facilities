import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Stage, canWebGL } from './scene/stage.js';

/*
  React wrapper around a Stage. `build()` returns { models, views } and is
  only called once WebGL is known to work. `still` is the picture shown
  until the first frame (and if WebGL is unavailable).
*/
const MachineCanvas = forwardRef(function MachineCanvas({ build, still, className = '', label, drag = false }, ref) {
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const [ready, setReady] = useState(false);

  useImperativeHandle(ref, () => ({
    show: (i) => stageRef.current?.show(i),
    setTurn: (r) => stageRef.current?.setTurn(r),
  }), []);

  useEffect(() => {
    if (!canWebGL()) return undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const { models, views } = build();
    const stage = new Stage(canvasRef.current, { models, views, reduced, drag, onReady: () => setReady(true) });
    stageRef.current = stage;
    return () => { stage.dispose(); stageRef.current = null; };
    // build is stable per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`mc ${ready ? 'is-ready' : ''} ${className}`} role="img" aria-label={label}>
      {still && <img className="mc-still" src={still} alt="" aria-hidden="true" />}
      <canvas ref={canvasRef} className="mc-canvas" />
    </div>
  );
});

export default MachineCanvas;
