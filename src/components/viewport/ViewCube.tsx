import { useMemo } from 'react';
import * as THREE from 'three';
import { useStrings } from '@/i18n';
import type { QuickCameraView } from './ViewportController';

interface ViewCubeProps {
  quaternion: [number, number, number, number];
  onSelectView: (view: QuickCameraView) => void;
}

export function ViewCube({ quaternion, onSelectView }: ViewCubeProps) {
  const s = useStrings();

  const cssTransform = useMemo(() => {
    const q = new THREE.Quaternion(quaternion[0], quaternion[1], quaternion[2], quaternion[3]).invert();
    const m = new THREE.Matrix4().makeRotationFromQuaternion(q);
    const e = m.elements;
    // Flip Y for CSS screen coordinates
    return `matrix3d(${e[0]},${-e[1]},${e[2]},0,${-e[4]},${e[5]},${-e[6]},0,${e[8]},${-e[9]},${e[10]},0,0,0,0,1)`;
  }, [quaternion]);

  const faceClass =
    'absolute inset-0 grid place-items-center border border-[#cbd5e1] bg-white/90 text-[9px] font-semibold tracking-wider text-[#334155] select-none hover:bg-[#eff6ff] hover:text-[#1d4ed8] transition-colors cursor-pointer';

  return (
    <div
      className="pointer-events-auto relative h-14 w-14"
      style={{ perspective: '240px' }}
      aria-label={s.viewport.viewCubeLabel}
    >
      <div
        className="relative h-full w-full"
        style={{ transformStyle: 'preserve-3d', transform: `scale(0.84) ${cssTransform}` }}
      >
        <button type="button" onClick={() => onSelectView('cut')} className={faceClass} style={{ transform: 'translateZ(28px)' }}>
          {s.viewport.faceFront}
        </button>
        <button type="button" onClick={() => onSelectView('general')} className={faceClass} style={{ transform: 'rotateY(180deg) translateZ(28px)' }}>
          {s.viewport.faceBack}
        </button>
        <button type="button" onClick={() => onSelectView('front')} className={faceClass} style={{ transform: 'rotateY(90deg) translateZ(28px)' }}>
          {s.viewport.faceRight}
        </button>
        <button type="button" onClick={() => onSelectView('general')} className={faceClass} style={{ transform: 'rotateY(-90deg) translateZ(28px)' }}>
          {s.viewport.faceLeft}
        </button>
        <button type="button" onClick={() => onSelectView('top')} className={faceClass} style={{ transform: 'rotateX(90deg) translateZ(28px)' }}>
          {s.viewport.faceTop}
        </button>
        <button type="button" onClick={() => onSelectView('general')} className={faceClass} style={{ transform: 'rotateX(-90deg) translateZ(28px)' }}>
          {s.viewport.faceBottom}
        </button>
      </div>
    </div>
  );
}
