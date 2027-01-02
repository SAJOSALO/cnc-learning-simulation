import { useEffect, useRef, useState } from 'react';
import { BookOpen, Cpu, FileCode2, Keyboard, Ruler, X } from 'lucide-react';
import { useStrings } from '@/i18n';

type GuideTabId = 'quickstart' | 'machines' | 'dialects' | 'analytics' | 'shortcuts';

const GUIDE_TABS: readonly { id: GuideTabId; label: string; Icon: typeof BookOpen }[] = [
  { id: 'quickstart', label: 'Inicio rápido', Icon: BookOpen },
  { id: 'machines', label: 'Máquinas', Icon: Cpu },
  { id: 'dialects', label: 'G-code e ISO', Icon: FileCode2 },
  { id: 'analytics', label: 'Ecuaciones y Medir 2D', Icon: Ruler },
  { id: 'shortcuts', label: 'Atajos', Icon: Keyboard },
];

export interface UserGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export function UserGuideModal({ open, onClose }: UserGuideModalProps) {
  const s = useStrings();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const tabRefs = useRef<Record<GuideTabId, HTMLButtonElement | null>>({
    quickstart: null,
    machines: null,
    dialects: null,
    analytics: null,
    shortcuts: null,
  });
  const [activeTab, setActiveTab] = useState<GuideTabId>('quickstart');

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  // Fallback light-dismiss for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dlg.close();
    };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % GUIDE_TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + GUIDE_TABS.length) % GUIDE_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = GUIDE_TABS.length - 1;
    if (nextIdx < 0) return;

    e.preventDefault();
    const nextTab = GUIDE_TABS[nextIdx];
    setActiveTab(nextTab.id);
    const btn = tabRefs.current[nextTab.id];
    btn?.focus();
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <dialog
      ref={dialogRef}
      id="user-guide-dialog"
      aria-labelledby="user-guide-title"
      onClose={onClose}
      className="w-[780px] max-w-[94dvw]"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="flex max-h-[86dvh] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#e2e8f0] px-5 py-3.5">
          <h1 id="user-guide-title" className="text-sm font-semibold text-[#0f172a]">
            {s.dialogs.guideTitle}
          </h1>
          <button
            type="button"
            onClick={onClose}
            aria-label={s.dialogs.close}
            className="rounded-md p-1 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Secciones de la guía de usuario"
          className="cad-tablist shrink-0 gap-1 border-b border-[#e2e8f0] bg-[#f8fafc] px-4"
        >
          {GUIDE_TABS.map((tab, idx) => {
            const selected = activeTab === tab.id;
            const TabIcon = tab.Icon;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`guide-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`cad-tab inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  selected ? 'text-[#2563eb]' : 'text-[#475569] hover:text-[#0f172a]'
                }`}
              >
                <TabIcon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="cad-scroll min-h-0 flex-1 text-xs leading-relaxed text-[#334155]">
          <div role="tabpanel" aria-labelledby="guide-tab-quickstart" hidden={activeTab !== 'quickstart'}>
            <div className="space-y-4 p-5">
              <p className="text-[#475569]">
                Simulador CNC educativo con tres máquinas industriales inspiradas en Haas (
                <strong>ST-20</strong>, <strong>VF-2</strong> y <strong>UMC-750</strong>), remoción de
                material continua en tiempo real y analítica física honesta sin sensores ficticios.
              </p>
              <ol className="space-y-2.5 pl-4 text-[#1e293b] list-decimal">
                <li>
                  <strong>Cambiar de máquina:</strong> pulsa la píldora superior izquierda (ej.{' '}
                  <code className="rounded bg-[#f1f5f9] px-1 py-0.5 text-[11px]">TORNO-CNC / G54</code>).
                  Cada máquina conserva su programa G-code y bruto en <code>IndexedDB</code>.
                </li>
                <li>
                  <strong>Cargar ejercicio o editar G-code:</strong> abre el panel lateral derecho (
                  <strong>Panel</strong>), elige un ejercicio en <strong>Proyecto</strong> o edita el código
                  en <strong>G-code</strong> y pulsa <strong>Compilar</strong>.
                </li>
                <li>
                  <strong>Controlar la simulación:</strong> usa la línea de tiempo inferior (
                  <em>Reiniciar</em>, <em>Paso atrás</em>, <em>Reproducir / Pausar</em>,{' '}
                  <em>Paso adelante</em>, barra interactiva y velocidad <code>0.25×–10×</code>).
                </li>
                <li>
                  <strong>Explorar en 3D:</strong> alterna entre <em>Orbitar</em>, <em>Desplazar</em>,{' '}
                  <em>Encuadrar</em>, <em>Sección</em> y el menú <strong>Capas</strong> (Bruto, Trayectorias,
                  Remoción, Máquina, Cabina, Puerta abierta, Colisiones, Virutas). Usa el{' '}
                  <strong>ViewCube</strong> o las vistas rápidas (<em>General</em>, <em>Corte</em>,{' '}
                  <em>Frontal</em>, <em>Superior</em>).
                </li>
                <li>
                  <strong>Expandir el panel:</strong> arrastra el divisor entre el visor y el panel derecho
                  o expande el panel a pantalla completa cuando edites programas largos o ecuaciones.
                </li>
              </ol>
              <div className="rounded-lg border border-[#bfdbfe] bg-[#eff6ff] p-3 text-[11px] text-[#1e3a8a]">
                <strong>Tip de inspección:</strong> en <strong>VF-2</strong> y <strong>UMC-750</strong>, la
                vista rápida <strong>Superior</strong> (tecla <code>4</code>) oculta temporalmente el cabezal
                superior para inspeccionar el relieve mecanizado sin obstrucciones.
              </div>
            </div>
          </div>

          <div role="tabpanel" aria-labelledby="guide-tab-machines" hidden={activeTab !== 'machines'}>
            <div className="space-y-3.5 p-5">
              <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-[#0f172a]">
                    Torno CNC 2 Ejes — estilo Haas ST-20 (TORNO-CNC)
                  </h2>
                  <span className="rounded bg-white px-2 py-0.5 text-[10px] font-medium text-[#475569] ring-1 ring-[#e2e8f0] tabular-nums">
                    30–4 500 RPM · 11 kW · η=0.80
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-[#475569]">
                  Bancada inclinada 35°, torreta lateral BMT de 12 estaciones (trasera por defecto; conmutable
                  a delantera), X diametral o radial, contrapunto configurable y perfil axilsimétrico 2D.
                </p>
                <p className="mt-1.5 text-[11px] text-[#334155]">
                  <strong>Herramientas T01–T06:</strong> CNMG 120408, CCMT 09T304, Ranurado 3 mm, Roscado
                  16ER AG60, Broca Ø14 mm, Mandrinado <code>S16Q-SCLCR 09</code>.
                </p>
                <p className="mt-1 text-[11px] text-[#64748b]">
                  Ejercicios: Eje escalonado · Eje perfilado + roscado M24×2 · Buje escalonado · Diagnóstico
                  de colisión.
                </p>
              </div>

              <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-[#0f172a]">
                    Fresadora Vertical 3 Ejes — Haas VF-2 (VF-2 · 3X)
                  </h2>
                  <span className="rounded bg-white px-2 py-0.5 text-[10px] font-medium text-[#475569] ring-1 ring-[#e2e8f0] tabular-nums">
                    50–8 100 RPM · 22.4 kW · η=0.85
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-[#475569]">
                  Husillo CAT40, cambiador lateral SMTC de 20 estaciones, mesa con ranuras en T, prensa Kurt
                  D688 y remoción continua heightfield 2.5D estanca. Origen <code>G54</code>: centro superior
                  del bloque (<code>Z=0</code>).
                </p>
                <p className="mt-1.5 text-[11px] text-[#334155]">
                  <strong>Herramientas CAT40 T01–T05:</strong> Planeado Ø50 (5 APKT), Plana Ø12 (4 filos),
                  Plana Ø8 (4 filos), Esférica Ø10 (R5), Broca helicoidal HSS-Co Ø10 (118°).
                </p>
                <p className="mt-1 text-[11px] text-[#64748b]">
                  Ejercicios: Planeado + cajera + G83 · Isla circular y chavetero · Canales con fresa esférica.
                </p>
              </div>

              <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-[#0f172a]">
                    Fresadora 5 Ejes Trunnion A/C — Haas UMC-750 (UMC-750 · 5X)
                  </h2>
                  <span className="rounded bg-white px-2 py-0.5 text-[10px] font-medium text-[#475569] ring-1 ring-[#e2e8f0] tabular-nums">
                    50–12 000 RPM · A: -35.5°/+111°
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-[#475569]">
                  Mesa trunnion basculante/rotativa A/C con TCPC (<code>G43.4</code>), pórtico X/Y/Z, remoción
                  volumétrica 3D SDF cuantizada (<code>Int16Array</code>, 1.6 mm) e isosuperficie suave{' '}
                  <em>Surface Nets</em>.
                </p>
                <p className="mt-1.5 text-[11px] text-[#334155]">
                  <strong>Herramientas:</strong> catálogo compartido CAT40 <code>T01–T05</code>.
                </p>
                <p className="mt-1 text-[11px] text-[#64748b]">
                  Ejercicios: Indexado 3+2 multicara · Contorneado simultáneo 5X TCPC · Pirámide truncada
                  (AISI 1045).
                </p>
              </div>
            </div>
          </div>

          <div role="tabpanel" aria-labelledby="guide-tab-dialects" hidden={activeTab !== 'dialects'}>
            <div className="space-y-4 p-5">
              <div className="rounded-lg border border-[#fde68a] bg-[#fffbeb] p-3 text-[11px] text-[#92400e]">
                <strong>Honestidad normativa:</strong> no se declara conformidad universal con ISO 6983. Los
                dialectos son subconjuntos explícitos; cualquier código no soportado genera diagnóstico con
                número de línea y nunca se ignora en silencio.
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[#e2e8f0] p-3.5">
                  <h2 className="text-xs font-semibold text-[#0f172a]">rs274-ngc+lathe-iso v0.1</h2>
                  <ul className="mt-2 space-y-1 text-[11px] text-[#475569]">
                    <li>
                      <code>G18</code> (plano ZX), <code>G20/G21</code>, <code>G90/G91</code>,{' '}
                      <code>G94/G95</code>, <code>G54</code>, <code>G40</code>
                    </li>
                    <li>
                      <code>G96</code> (VCC con límite <code>G50 S</code>), <code>G97</code> (RPM fijas)
                    </li>
                    <li>
                      <code>G0</code>, <code>G1</code>, <code>G2/G3</code>, <code>G32</code> (roscado con paso{' '}
                      <code>F</code>)
                    </li>
                    <li>
                      <code>TxxYY</code>, <code>M3/M4/M5</code>, <code>M8/M9</code>, <code>M30</code>
                    </li>
                  </ul>
                </div>
                <div className="rounded-lg border border-[#e2e8f0] p-3.5">
                  <h2 className="text-xs font-semibold text-[#0f172a]">rs274-ngc+mill-iso v0.1</h2>
                  <ul className="mt-2 space-y-1 text-[11px] text-[#475569]">
                    <li>
                      <code>G17</code> (plano XY), <code>G20/G21</code>, <code>G90</code>, <code>G94</code>,{' '}
                      <code>G40</code>, <code>G54</code>
                    </li>
                    <li>
                      <code>G0</code>, <code>G1</code>, <code>G2/G3</code> (<code>I/J</code>), ejes{' '}
                      <code>A/C</code> en 5X
                    </li>
                    <li>
                      <code>G43 Hxx</code> (3X), <code>G43.4 Hxx</code> (TCPC 5X), <code>G49</code>
                    </li>
                    <li>
                      <code>G80/G81/G83</code>, <code>M6 Txx</code>, <code>S M3/M5</code>, <code>M8/M9</code>,{' '}
                      <code>M30</code>
                    </li>
                  </ul>
                </div>
              </div>
              <p className="text-[11px] text-[#475569]">
                Unidades internas canónicas: <code>mm</code>, <code>s</code>, <code>rpm</code> y{' '}
                <code>rad</code>. La conversión imperial <code>G20</code> (1 in = 25.4 mm) se realiza una
                sola vez al compilar. Usa comentarios <code>(OP1: ...)</code> para nombrar operaciones en la
                pestaña <strong>Secuencia</strong>.
              </p>
            </div>
          </div>

          <div role="tabpanel" aria-labelledby="guide-tab-analytics" hidden={activeTab !== 'analytics'}>
            <div className="space-y-4 p-5">
              <div>
                <h2 className="text-xs font-semibold text-[#0f172a]">
                  18 fórmulas físicas registradas (Groover / Boothroyd)
                </h2>
                <p className="mt-1 text-[11px] text-[#475569]">
                  Cada ecuación declara su <code>modelStatus</code> (<strong>Exacta</strong>,{' '}
                  <strong>Aproximada ideal</strong> o <strong>Referencia empírica</strong>). Pulsa cualquier
                  métrica de <strong>Telemetría</strong> para abrir su fórmula y probar el modo{' '}
                  <strong>What-If</strong>. No se muestran fuerzas triaxiales (<code>Fx/Fy/Fz</code>),
                  temperatura (<code>°C</code>), vibración FFT ni IA ficticia.
                </p>
              </div>

              <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
                <h3 className="text-xs font-semibold text-[#0f172a]">Calibradores Medir 2D</h3>
                <ul className="mt-1.5 space-y-1 text-[11px] text-[#475569]">
                  <li>
                    <strong>ST-20 (Torno):</strong> perfil diametral/radial axial para diámetros y escalones.
                  </li>
                  <li>
                    <strong>VF-2 (3X):</strong> mapa de alturas Z 2D para cajeras, islas y barrenos.
                  </li>
                  <li>
                    <strong>UMC-750 (5X):</strong> sección horizontal <strong>Z-slice</strong> del volumen SDF
                    3D con deslizador de altura <code>Z</code>.
                  </li>
                </ul>
              </div>

              <div className="rounded-lg border border-[#e2e8f0] p-3.5">
                <h3 className="text-xs font-semibold text-[#0f172a]">Códigos de colisión en Validación</h3>
                <ul className="mt-1.5 space-y-1 text-[11px] text-[#475569]">
                  <li>
                    <code>AXIS_LIMIT_EXCEEDED</code>: carrera lineal o rotativa (<code>A/C</code>) fuera de
                    límites.
                  </li>
                  <li>
                    <code>RAPID_IN_MATERIAL</code>: movimiento rápido <code>G0</code> atravesando material.
                  </li>
                  <li>
                    <code>SPINDLE_OFF_CUT</code>: corte con husillo detenido (<code>M5</code> / <code>S0</code>
                    ).
                  </li>
                  <li>
                    <code>VISE_COLLISION</code> / <code>TABLE_COLLISION</code>: contacto con prensa o mesa.
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div role="tabpanel" aria-labelledby="guide-tab-shortcuts" hidden={activeTab !== 'shortcuts'}>
            <div className="p-5">
              <p className="mb-3 text-[11px] text-[#475569]">
                Los atajos se desactivan automáticamente cuando escribes en el editor G-code o en cualquier
                campo de entrada.
              </p>
              <table className="w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-[#e2e8f0] text-[#64748b]">
                    <th className="py-2 pr-4 font-semibold">Tecla</th>
                    <th className="py-2 font-semibold">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f9] text-[#1e293b]">
                  {[
                    ['Espacio', 'Reproducir / Pausar la simulación'],
                    ['←', 'Paso atrás (bloque anterior)'],
                    ['→', 'Paso adelante (bloque siguiente)'],
                    ['R', 'Reiniciar al instante t = 0 s'],
                    ['1', 'Vista rápida General'],
                    ['2', 'Vista rápida Corte'],
                    ['3', 'Vista rápida Frontal'],
                    ['4', 'Vista rápida Superior (oculta cabezal en VF-2 / UMC-750)'],
                    ['?', 'Abrir / cerrar esta Guía de usuario'],
                    ['Esc', 'Cerrar el diálogo modal activo'],
                  ].map(([key, action]) => (
                    <tr key={key}>
                      <td className="py-2 pr-4">
                        <kbd className="inline-flex min-w-7 items-center justify-center rounded border border-[#cbd5e1] bg-[#f8fafc] px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-[#0f172a]">
                          {key}
                        </kbd>
                      </td>
                      <td className="py-2">{action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-2.5 text-[11px] text-[#64748b]">
          <span>Referencia completa en repositorio: <code>docs/USER_GUIDE.md</code></span>
          <form method="dialog">
            <button
              type="submit"
              className="rounded-md border border-[#cbd5e1] bg-white px-3 py-1 text-xs font-medium text-[#0f172a] transition-colors hover:bg-[#f1f5f9] cursor-pointer"
            >
              {s.dialogs.close}
            </button>
          </form>
        </div>
      </div>
    </dialog>
  );
}
